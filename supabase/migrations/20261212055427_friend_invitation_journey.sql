-- Add email invitations alongside existing verified friend claims. Only the mail worker receives raw tokens.
create table private.friend_mail_invites (
 id uuid primary key default gen_random_uuid(), sponsor uuid not null references public.profiles(id) on delete cascade,
 recipient text not null check (recipient=lower(trim(recipient)) and length(recipient) between 3 and 254),
 sport text not null check (sport in ('afl','nrl','nfl')),
 requested_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '30 days',
 consent_version text not null default 'express-one-invite-v1',
 state text not null default 'queued' check(state in ('queued','dispatching','sent','review','suppressed')),
 token_hash bytea unique, stop_hash bytea unique, lease uuid unique, dispatched_at timestamptz, sent_at timestamptz,
 joined uuid unique, registered_at timestamptz, email_verified_at timestamptz, attributed_at timestamptz, rewarded_at timestamptz
);
create index friend_mail_sponsor_date on private.friend_mail_invites(sponsor,requested_at desc);
create index friend_mail_recipient_date on private.friend_mail_invites(recipient,requested_at desc);
create index friend_mail_queue on private.friend_mail_invites(requested_at) where state='queued';
create table private.friend_mail_stops(address_hash bytea primary key, stopped_at timestamptz not null default now());
alter table private.friend_mail_invites enable row level security;
alter table private.friend_mail_stops enable row level security;
revoke all on private.friend_mail_invites,private.friend_mail_stops from public,anon,authenticated,service_role,docked_app,docked_commercial_app;
alter table private.friend_pack_claims add column registered_at timestamptz, add column rewarded_at timestamptz,
 add column entry_method text check(entry_method in ('code','link','email'));
alter table private.friend_pack_claims alter column registered_at set default now();
create index friend_claim_sponsor on private.friend_pack_claims(sponsor,registered_at desc);

create function private.friend_dashboard() returns jsonb language plpgsql security definer set search_path='' as $$
declare m uuid:=auth.uid(); reason text; code text; p public.profiles; u auth.users;
begin
 if m is null or not exists(select from auth.sessions s where s.user_id=m and s.id::text=auth.jwt()->>'session_id' and (s.not_after is null or s.not_after>now())) then raise insufficient_privilege; end if;
 select * into p from public.profiles where id=m;
 select * into u from auth.users where id=m;
 reason:=case
 when not private.friend_packs_open() then 'closed'
 when exists(select from private.roles where user_id=m) then 'staff'
 when p.id is null or p.disabled_at is not null or u.deleted_at is not null then 'restricted'
 when p.country is distinct from 'AU' or p.state is null or p.state not in ('NSW','QLD','VIC','TAS') then 'region'
 when u.email_confirmed_at is null then 'email'
 when not private.public_phone_verified(m) then 'phone'
 when not exists(select from private.social_profiles where user_id=m and nullif(handle,'') is not null) then 'username'
 when p.accepted_version is distinct from nullif(current_setting('docked.reward_terms',true),'') or not coalesce((select c.granted and c.version=current_setting('docked.reward_privacy',true) from private.consent_events c where c.user_id=m and c.purpose='privacy' order by c.created_at desc,c.id desc limit 1),false) then 'consent'
 when commercial_billing.reward_member(m) is not true or private.friend_pack_member(m) is not true then 'restricted'
 else 'eligible' end;
 if reason='eligible' then code:=private.friend_invite(m); end if;
 return jsonb_build_object('reason',reason,'code',code,
 'sent',(select count(*) from private.friend_mail_invites where sponsor=m and sent_at is not null),
 'pending',(select count(*) from private.friend_pack_claims where sponsor=m and issuance_txid is null and retry_after<'infinity')
   +(select count(*) from private.friend_mail_invites where sponsor=m and sent_at is not null and joined is null and expires_at>now()),
 'earned',(select count(*) from private.friend_pack_claims where (sponsor=m or joined=m) and issuance_txid is not null),
 'recent',coalesce((select jsonb_agg(to_jsonb(r) order by r.at desc) from (
   select pack.created_at as at,c.sport from private.friend_pack_claims c
   join commercial_billing.packs pack on pack.friend_claim=c.id and pack.member_id=m
   where (c.sponsor=m or c.joined=m) and c.issuance_txid is not null
   order by pack.created_at desc limit 10) r),'[]'::jsonb));
end $$;

create function commercial_billing.request_friend_mail(address text, selected_sport text, consent boolean) returns uuid language plpgsql security definer set search_path='' as $$
declare m uuid:=auth.uid(); addr text:=lower(trim(address)); ticket uuid:=gen_random_uuid();
begin
 if commercial_billing.reward_member(m) is not true or private.friend_invite(m) is null then raise insufficient_privilege; end if;
 if consent is not true or selected_sport not in ('afl','nfl','nrl') or length(addr)>254 or addr !~ '^[^[:space:]@<>]+@[^[:space:]@<>]+\.[^[:space:]@<>]+$' then raise invalid_parameter_value; end if;
 perform pg_advisory_xact_lock(hashtextextended(m::text,92851));
 perform pg_advisory_xact_lock(hashtextextended(addr,92852));
 if (select count(*) from private.friend_mail_invites where sponsor=m and requested_at>now()-interval '1 day')>=5 then raise exception 'Daily invitation limit'; end if;
 -- Same receipt for a suppressed request. Do not query account membership to decide whether to send.
 insert into private.friend_mail_invites(id,sponsor,recipient,sport,state) values(ticket,m,addr,selected_sport,
 case when exists(select from private.friend_mail_stops where address_hash=sha256(convert_to(addr,'UTF8')))
 or exists(select from auth.users where id=m and lower(email)=addr)
 or exists(select from private.friend_mail_invites where recipient=addr and requested_at>now()-interval '7 days' and state<>'suppressed')
 then 'suppressed' else 'queued' end);
 return ticket;
end $$;

create function public.docked_friend_invitation_mail(p_action text,p_claim uuid) returns jsonb language plpgsql security definer set search_path='' as $$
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
 return jsonb_build_object('email',job.recipient,'token',token,'stop',stop,'code',code,'sport',job.sport);
end $$;
create function private.stop_friend_mail(t text) returns void language sql security definer set search_path='' as $$
 insert into private.friend_mail_stops(address_hash) select sha256(convert_to(recipient,'UTF8')) from private.friend_mail_invites where stop_hash=sha256(convert_to(t,'UTF8')) on conflict do nothing
$$;
create function private.friend_invitation_context(t text) returns table(code text,sport text) language sql stable security definer set search_path='' as $$
 select i.code,e.sport from private.friend_mail_invites e join private.friend_invites i on i.member=e.sponsor
 where e.token_hash=sha256(convert_to(t,'UTF8')) and e.joined is null and e.state in ('sent','dispatching','review')
 and e.expires_at>now() and private.friend_code_available(i.code,'NSW')
$$;
create function private.friend_invite_matches(t text,code text,address text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from private.friend_invitation_context($1) ctx join private.friend_mail_invites e on e.token_hash=sha256(convert_to($1,'UTF8')) where ctx.code=upper($2) and e.recipient=lower(trim($3)))
$$;
create function private.register_friend_invite(m uuid,code text,sport text,t text,method text) returns boolean language plpgsql security definer set search_path='' as $$
declare address text; mail uuid;
begin
 select lower(email) into address from auth.users where id=m;
 if t is not null and private.friend_invite_matches(t,code,address) is not true then return false; end if;
 select e.id into mail from private.friend_mail_invites e join private.friend_invites i on i.member=e.sponsor
 where i.code=upper($2) and e.recipient=address and e.joined is null and e.expires_at>now()
 and e.state in ('sent','dispatching','review') and (t is null or e.token_hash=sha256(convert_to(t,'UTF8')))
 order by e.requested_at desc limit 1 for update of e;
 if t is not null and mail is null then return false; end if;
 if private.bind_friend_pack(m,code,sport) is not true then return false; end if;
 update private.friend_pack_claims set entry_method=case when mail is not null then 'email' when method='link' then 'link' else 'code' end where joined=m;
 if mail is not null then update private.friend_mail_invites set joined=m,registered_at=now() where id=mail; end if;
 return true;
end $$;
create function private.friend_verified_recipient() returns trigger language plpgsql security definer set search_path='' as $$
declare confirmed timestamptz;
begin
 -- joined/registered_at reserve the signup while verification is pending. Only a verified match becomes an attributed email referral.
 if exists(select from private.friend_mail_invites e where e.joined=new.joined) then
  select u.email_confirmed_at into confirmed from auth.users u join private.friend_mail_invites e on e.joined=u.id
  where u.id=new.joined and lower(u.email)=e.recipient and u.email_confirmed_at is not null for share of u;
  if confirmed is null then raise exception 'Invitation recipient verification required'; end if;
  update private.friend_mail_invites set email_verified_at=confirmed,attributed_at=now(),rewarded_at=now() where joined=new.joined;
 end if;
 new.rewarded_at:=now();
 return new;
end $$;
create trigger friend_verified_recipient before update of issuance_txid on private.friend_pack_claims for each row
 when(old.issuance_txid is null and new.issuance_txid is not null) execute function private.friend_verified_recipient();

create or replace function commercial_billing.friend_pack_pending() returns table(id uuid) language sql stable security definer set search_path='' as $$
 select c.id from private.friend_pack_claims c join private.verified_phone_claims v on v.user_id=c.joined
 join auth.users u on u.id=c.joined and u.email_confirmed_at is not null
 where private.friend_packs_open() and c.issuance_txid is null and c.retry_after<=statement_timestamp()
 and not exists(select from private.friend_mail_invites e where e.joined=c.joined and e.recipient is distinct from lower(u.email))
 order by c.retry_after,c.id limit 30
$$;

revoke all on function private.friend_dashboard(),commercial_billing.request_friend_mail(text,text,boolean),public.docked_friend_invitation_mail(text,uuid),
 private.stop_friend_mail(text),private.friend_invitation_context(text),private.friend_invite_matches(text,text,text),private.register_friend_invite(uuid,text,text,text,text),private.friend_verified_recipient()
 from public,anon,authenticated,service_role,docked_app,docked_commercial_app,docked_beta_app;
grant execute on function private.friend_dashboard(),private.stop_friend_mail(text),private.friend_invitation_context(text),private.friend_invite_matches(text,text,text),private.register_friend_invite(uuid,text,text,text,text) to docked_app;
grant execute on function commercial_billing.request_friend_mail(text,text,boolean) to docked_commercial_app;
grant execute on function public.docked_friend_invitation_mail(text,uuid) to service_role;

create function private.friend_mail_receipt(ticket uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('status',case when state='sent' then 'sent' when state='review' or (state='dispatching' and dispatched_at<now()-interval '15 minutes') then 'review' else 'received' end,
   'sent',(select count(*) from private.friend_mail_invites where sponsor=auth.uid() and sent_at is not null),
   'pending',(select count(*) from private.friend_pack_claims where sponsor=auth.uid() and issuance_txid is null and retry_after<'infinity')
     +(select count(*) from private.friend_mail_invites where sponsor=auth.uid() and sent_at is not null and joined is null and expires_at>now()))
 from private.friend_mail_invites where id=ticket and sponsor=auth.uid()
$$;
revoke all on function private.friend_mail_receipt(uuid) from public,anon,authenticated,service_role;
grant execute on function private.friend_mail_receipt(uuid) to docked_app;

-- Existing staff member profiles already use this scoped, paginated Referrals history. Keep its access check and historical sources.
create function private.friend_crm_events(subject uuid) returns table(at timestamptz,kind text,detail text,reference text)
language sql stable set search_path='' as $$
 select e.requested_at,'Email invitation',concat_ws(' · ',case when e.state='dispatching' and e.dispatched_at<now()-interval '15 minutes' then 'Delivery needs review' when e.joined is null and e.expires_at<now() then 'Expired' else initcap(e.state) end,upper(e.sport)),e.id::text
 from private.friend_mail_invites e where e.sponsor=subject or e.joined=subject
 union all
 select coalesce(c.registered_at,u.created_at),'Referral registration',
 concat_ws(' · ',case when c.joined=subject then 'Referred member' else 'Referring member' end,upper(c.sport),c.entry_method,
 case when c.issuance_txid is not null then 'Reward allocated'
 when u.email_confirmed_at is null then 'Awaiting email verification'
 when e.id is not null and e.recipient<>lower(u.email) then 'Invited email does not match'
 when not private.public_phone_verified(c.joined) then 'Awaiting mobile verification'
 when c.retry_after='infinity' then 'Ineligible' else 'Verified · awaiting allocation' end),c.id::text
 from private.friend_pack_claims c left join auth.users u on u.id=c.joined left join private.friend_mail_invites e on e.joined=c.joined
 where c.sponsor=subject or c.joined=subject
 union all
 select coalesce(c.rewarded_at,p.created_at),'Referral pack allocated','Standard 9-card pack · '||upper(c.sport),p.id::text
 from private.friend_pack_claims c join commercial_billing.packs p on p.friend_claim=c.id and p.member_id=subject
 where c.issuance_txid is not null and (c.sponsor=subject or c.joined=subject)
$$;
revoke all on function private.friend_crm_events(uuid) from public,anon,authenticated,service_role,docked_app,docked_commercial_app;
do $migration$
declare f text; anchor text:='union all select f.recorded_at,''Referral signup''';
begin
 if to_regprocedure('private.crm_history(uuid,text,text,integer)') is not null then
  select pg_get_functiondef('private.crm_history(uuid,text,text,integer)'::regprocedure) into f;
  if position(anchor in f)=0 or position('perform private.crm_staff_actor()' in f)=0 then raise exception 'Review installed CRM history before extending it'; end if;
  execute replace(f,anchor,'union all select r.at,r.kind,r.detail,r.reference from private.friend_crm_events(member) r where section in (''Activity'',''Referrals'') '||anchor);
 end if;
end $migration$;
