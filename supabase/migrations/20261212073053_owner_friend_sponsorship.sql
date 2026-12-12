-- Only individually enrolled owners can sponsor a customer without collecting a pack.
create table private.friend_owner_sponsors (
 member uuid primary key references public.profiles(id) on delete cascade
);
alter table private.friend_owner_sponsors enable row level security;
revoke all on private.friend_owner_sponsors from public,anon,authenticated,service_role,docked_app,docked_commercial_app,docked_beta_app;

alter table private.friend_pack_claims add column customer_only boolean not null default false;

create function private.friend_owner_sponsor(m uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select from private.friend_owner_sponsors o join private.roles r on r.user_id=o.member and r.role='owner' where o.member=m)
$$;

create function private.friend_sponsor_eligible(m uuid) returns boolean language sql stable set search_path='' as $$
 select private.friend_pack_member(m) or (private.friend_owner_sponsor(m) and exists(
 select from public.profiles p join auth.users u on u.id=p.id where p.id=m
 and p.country='AU' and p.state in ('NSW','VIC','QLD','TAS') and p.age_attested and p.disabled_at is null
 and u.deleted_at is null and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
 and (u.banned_until is null or u.banned_until<=now()) and private.public_phone_verified(m)
 and launch_transition.identity_allowed(m)
 and not exists(select from private.owner_customer_restrictions where user_id=m and restricted_at is not null)
 and not exists(select from commercial_billing.recovery_cases where member_id=m and state='OPEN')))
$$;
revoke all on function private.friend_owner_sponsor(uuid),private.friend_sponsor_eligible(uuid) from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;

create function private.immutable_friend_terms() returns trigger language plpgsql set search_path='' as $$
begin
 if (new.sponsor,new.joined,new.customer_only,new.sport) is distinct from (old.sponsor,old.joined,old.customer_only,old.sport)
 then raise exception 'Registered referral terms are immutable'; end if;
 return new;
end $$;
revoke all on function private.immutable_friend_terms() from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;
create trigger immutable_friend_terms before update of sponsor,joined,customer_only,sport on private.friend_pack_claims for each row execute function private.immutable_friend_terms();

create or replace function private.friend_invite(m uuid) returns text language plpgsql security definer set search_path='' as $$
declare result text; base text; candidate text; attempt integer:=0;
begin
 if not private.friend_packs_open() or not private.friend_sponsor_eligible(m) then return null; end if;
 select code into result from private.friend_invites where member=m;
 if found then return result; end if;
 select upper(regexp_replace(s.handle,'[^a-zA-Z0-9_]','','g'))||'-'||to_char(u.created_at at time zone 'Australia/Sydney','YYYY')
 into base from private.social_profiles s join auth.users u on u.id=s.user_id where s.user_id=m and nullif(s.handle,'') is not null;
 if base is null then return null; end if;
 loop
  candidate:=case when attempt=0 then base else base||'-'||attempt::text end;
  insert into private.friend_invites(member,code) values(m,candidate) on conflict do nothing returning code into result;
  if found then return result; end if;
  select code into result from private.friend_invites where member=m;
  if found then return result; end if;
  attempt:=attempt+1;
 end loop;
end $$;

create or replace function private.friend_code_available(invite text,region text) returns boolean language sql stable security definer set search_path='' as $$
 select private.friend_packs_open() and region=any(array['NSW','VIC','QLD','TAS']) and exists(
  select from private.friend_invites i where i.code=upper(invite) and private.friend_sponsor_eligible(i.member) and private.public_phone_verified(i.member))
$$;

create or replace function private.bind_friend_pack(m uuid,invite text,reward_sport text) returns boolean language sql security definer set search_path='' as $$
 with bound as (
  insert into private.friend_pack_claims(joined,sponsor,sport,customer_only)
  select m,i.member,reward_sport,private.friend_owner_sponsor(i.member) from private.friend_invites i join auth.users u on u.id=m
  join public.profiles p on p.id=u.id
  where i.code=upper(invite) and i.member<>m and u.created_at>=i.issued_at and u.created_at>=clock_timestamp()-interval '10 minutes'
  and u.deleted_at is null and reward_sport in ('afl','nrl','nfl') and private.friend_pack_member(m)
  and private.friend_code_available(i.code,p.state)
  and not exists(select from private.referral_signups where joined=m)
  on conflict(joined) do nothing returning id)
 select exists(select from bound)
$$;

create or replace function private.friend_delivery_account_eligible(m uuid,terms text,privacy text) returns boolean language sql stable set search_path='' as $$
 select private.public_phone_verified(m) and exists(
 select from public.profiles p join auth.users u on u.id=p.id
 where p.id=m and p.accepted_version=terms and u.deleted_at is null and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
 and (u.banned_until is null or u.banned_until<=now())
 and (select e.granted and e.version=privacy from private.consent_events e where e.user_id=m and e.purpose='privacy' order by e.created_at desc,e.id desc limit 1)
 and (select r.approved and not r.preview_community_only and r.minimum_age=18 and r.review_at>now() from private.region_policies r
      where r.country=p.country and r.state=p.state and r.effective_from<=now() and r.effective_to>now() order by r.effective_from desc,r.id desc limit 1))
 and not exists(select from private.social_profiles where user_id=m and status not in ('active','restricted'))
$$;

revoke all on function private.friend_delivery_account_eligible(uuid,text,text) from public,anon,authenticated,service_role,docked_app,docked_commercial_app,docked_beta_app;
create or replace function private.friend_delivery_eligible(m uuid,terms text,privacy text) returns boolean language sql stable set search_path='' as $$
 select private.friend_pack_member(m) and private.friend_delivery_account_eligible(m,terms,privacy)
$$;

create or replace function commercial_billing.reserve_friend_pair(k uuid,terms text,privacy text) returns jsonb language plpgsql security definer set search_path='' as $$
declare c private.friend_pack_claims; fingerprint bytea;
begin
 if auth.uid() is not null or not exists(select from private.friend_pack_program where enabled_since<=now() for share)
 or not exists(select from private.referral_policy where enabled for share) then return null; end if;
 select * into c from private.friend_pack_claims where id=k and issuance_txid is null and retry_after<=now() for update skip locked;
 if not found then return null; end if;
 if private.friend_delivery_eligible(c.joined,terms,privacy) is not true
 or (case when c.customer_only then
  private.friend_owner_sponsor(c.sponsor) and private.friend_sponsor_eligible(c.sponsor) and private.friend_delivery_account_eligible(c.sponsor,terms,privacy)
 else private.friend_delivery_eligible(c.sponsor,terms,privacy) end) is not true then
  perform commercial_billing.defer_friend_pack(k); return null;
 end if;
 select sha256(convert_to(p.phone_pepper::text||':'||v.canonical_phone||':'||p.phone_pepper::text,'UTF8')) into strict fingerprint
 from private.verified_phone_claims v cross join private.referral_policy p where v.user_id=c.joined for share of v;
 perform pg_advisory_xact_lock(hashtextextended(encode(fingerprint,'hex'),76109));
 if exists(select from private.referral_spins s where s.phone_fingerprint=fingerprint)
 or exists(select from private.friend_pack_claims other where other.phone_key=fingerprint) then
  update private.friend_pack_claims set retry_after='infinity' where id=k; return null;
 end if;
 update private.friend_pack_claims set issuance_txid=txid_current(),phone_key=fingerprint where id=k;
 return jsonb_build_object('sponsor',c.sponsor,'joined',c.joined,'sport',c.sport,'customerOnly',c.customer_only);
end $$;

create or replace function private.friend_pack_origin() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' then
  if new.friend_claim is distinct from old.friend_claim then raise exception 'Referral origin is immutable'; end if;
  return new;
 end if;
 if new.friend_claim is not null and (new.opened_at is not null or new.issuance_txid<>txid_current() or not exists(
 select from private.friend_pack_claims c where c.id=new.friend_claim and c.issuance_txid=txid_current()
 and (new.member_id=c.joined or (not c.customer_only and new.member_id=c.sponsor)) and c.sport=new.product->>'sport')) then raise exception 'Verified referral pair required'; end if;
 return new;
end $$;

create or replace function private.friend_pair_complete() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (select count(*) from commercial_billing.packs p where p.friend_claim=new.id and (p.member_id=new.joined or (not new.customer_only and p.member_id=new.sponsor))
 and 9=(select count(*) from commercial_billing.cards c where c.pack=p.id and c.owner_id=p.member_id and exists(
 select from commercial_billing.ownership_events e where e.card=c.id and e.to_member=p.member_id and e.reference='pack:'||p.id::text)))<>(case when new.customer_only then 1 else 2 end)
 then raise exception 'Complete Standard pack required for each eligible recipient'; end if;
 insert into private.social_notifications(recipient_id,type,title,href,group_key,dedupe_key)
 select s.id,'account','Your referral Standard 9-card pack is ready in My Packs.','/profile/referrals?packs='||new.sport,
 'Refer a friend','friend-pack:'||new.id||':'||s.user_id from private.social_profiles s where (s.user_id=new.joined or (not new.customer_only and s.user_id=new.sponsor))
 on conflict(dedupe_key) do nothing;
 return null;
end $$;

create or replace function private.friend_dashboard() returns jsonb language plpgsql security definer set search_path='' as $$
declare m uuid:=auth.uid(); reason text; code text; p public.profiles; u auth.users;
begin
 if m is null or not exists(select from auth.sessions s where s.user_id=m and s.id::text=auth.jwt()->>'session_id' and (s.not_after is null or s.not_after>now())) then raise insufficient_privilege; end if;
 select * into p from public.profiles where id=m;
 select * into u from auth.users where id=m;
 reason:=case
 when not private.friend_packs_open() then 'closed'
 when exists(select from private.roles where user_id=m) and not private.friend_owner_sponsor(m) then 'staff'
 when p.id is null or p.disabled_at is not null or u.deleted_at is not null then 'restricted'
 when p.country is distinct from 'AU' or p.state is null or p.state not in ('NSW','QLD','VIC','TAS') then 'region'
 when u.email_confirmed_at is null then 'email'
 when not private.public_phone_verified(m) then 'phone'
 when not exists(select from private.social_profiles where user_id=m and nullif(handle,'') is not null) then 'username'
 when p.accepted_version is distinct from nullif(current_setting('docked.reward_terms',true),'') or not coalesce((select c.granted and c.version=current_setting('docked.reward_privacy',true) from private.consent_events c where c.user_id=m and c.purpose='privacy' order by c.created_at desc,c.id desc limit 1),false) then 'consent'
 when commercial_billing.reward_member(m) is not true or private.friend_sponsor_eligible(m) is not true then 'restricted'
 else 'eligible' end;
 if reason='eligible' then code:=private.friend_invite(m); end if;
 return jsonb_build_object('reason',reason,'code',code,'customerOnly',private.friend_owner_sponsor(m),
 'sent',(select count(*) from private.friend_mail_invites where sponsor=m and sent_at is not null),
 'pending',(select count(*) from private.friend_pack_claims where sponsor=m and issuance_txid is null and retry_after<'infinity')
   +(select count(*) from private.friend_mail_invites where sponsor=m and sent_at is not null and joined is null and expires_at>now()),
 'earned',(select count(*) from private.friend_pack_claims where ((sponsor=m and not customer_only) or joined=m) and issuance_txid is not null),
 'recent',coalesce((select jsonb_agg(to_jsonb(r) order by r.at desc) from (
   select pack.created_at as at,c.sport from private.friend_pack_claims c
   join commercial_billing.packs pack on pack.friend_claim=c.id and pack.member_id=m
   where (c.sponsor=m or c.joined=m) and c.issuance_txid is not null
   order by pack.created_at desc limit 10) r),'[]'::jsonb));
end $$;

create or replace function public.docked_friend_invitation_mail(p_action text,p_claim uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare job private.friend_mail_invites; token text; stop text; code text;
begin
 if p_action in ('accepted','review') then
  update private.friend_mail_invites set state=case when p_action='accepted' then 'sent' else 'review' end,
    sent_at=case when p_action='accepted' then now() end where lease=p_claim and state='dispatching';
  return null;
 end if;
 if p_action<>'claim' or p_claim is null then raise invalid_parameter_value; end if;
 if not private.friend_packs_open() then return null; end if;
 select * into job from private.friend_mail_invites where state='queued' and expires_at>now() order by requested_at,id limit 1 for update skip locked;
 if not found then return null; end if;
 select i.code into code from private.friend_invites i where i.member=job.sponsor and private.friend_code_available(i.code,'NSW');
 if code is null or exists(select from private.friend_mail_stops where address_hash=sha256(convert_to(job.recipient,'UTF8')))
 or exists(select from auth.users u join private.consent_events c on c.user_id=u.id where lower(u.email)=job.recipient and not c.granted
   and (c.purpose='all_optional' or c.actor='one-click-unsubscribe')) then
  update private.friend_mail_invites set state='suppressed' where id=job.id; return null;
 end if;
 token:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 stop:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 update private.friend_mail_invites set state='dispatching',lease=p_claim,dispatched_at=now(),token_hash=sha256(convert_to(token,'UTF8')),stop_hash=sha256(convert_to(stop,'UTF8')) where id=job.id;
 return jsonb_build_object('email',job.recipient,'token',token,'stop',stop,'code',code,'sport',job.sport,'customerOnly',private.friend_owner_sponsor(job.sponsor));
end $$;

create or replace function private.friend_welcome() returns trigger language plpgsql security definer set search_path='' as $$
declare invite text;
begin
 if not exists(select from private.friend_pack_program f join auth.users u on u.id=new.user_id and u.created_at>=f.enabled_since)
 or exists(select from private.friend_invites where member=new.user_id) then return null; end if;
 invite:=private.friend_invite(new.user_id);
 if invite is not null then
  insert into private.social_notifications(recipient_id,type,title,href,group_key,dedupe_key)
  values(new.id,'account','Your referral code is '||invite||case when private.friend_owner_sponsor(new.user_id) then '. Invite a friend to receive a Standard 9-card pack when they verify their account.' else '. Invite a friend and each get a Standard 9-card pack when they verify their account.' end,
   '/profile/referrals','Refer a friend','friend-welcome:'||new.user_id) on conflict(dedupe_key) do nothing;
 end if;
 return null;
end $$;
