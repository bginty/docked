-- Keep enrolment closed until the customer release is activated. Earlier campaigns and earned awards have their own records.
create table private.friend_pack_program (
 singleton boolean primary key check(singleton), enabled_since timestamptz
);
insert into private.friend_pack_program values(true,null);
create table private.friend_invites (
 member uuid primary key references public.profiles(id) on delete cascade, code text not null unique,
 issued_at timestamptz not null default clock_timestamp()
);
create table private.friend_pack_claims (
 -- Preserve issuance evidence after account closure without retaining the personal invite code.
 id uuid primary key default gen_random_uuid(), joined uuid not null unique,
 sponsor uuid not null, sport text not null check(sport in ('afl','nrl','nfl')),
 retry_after timestamptz not null default now(), phone_key bytea unique, issuance_txid bigint,
 check(joined<>sponsor), check((issuance_txid is null)=(phone_key is null))
);
create index friend_pack_pending on private.friend_pack_claims(retry_after,id) where issuance_txid is null;
alter table private.friend_pack_program enable row level security;
alter table private.friend_invites enable row level security;
alter table private.friend_pack_claims enable row level security;
revoke all on private.friend_pack_program,private.friend_invites,private.friend_pack_claims from public,anon,authenticated,service_role,docked_app,docked_commercial_app,docked_beta_app;

create function private.friend_packs_open() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from private.friend_pack_program, private.referral_policy where enabled_since<=statement_timestamp() and enabled)
$$;
-- Apply the same participating regions, age, staff exclusions and account restrictions as the existing referral promotion.
create function private.friend_pack_member(m uuid) returns boolean language sql stable set search_path='' as $$
 select private.referral_campaign_member(m,array['NSW','VIC','QLD','TAS'])
 and not exists(select from private.owner_customer_restrictions where user_id=m and restricted_at is not null)
 and not exists(select from commercial_billing.recovery_cases where member_id=m and state='OPEN')
$$;
create function private.friend_invite(m uuid) returns text language plpgsql security definer set search_path='' as $$
declare result text; base text; candidate text; attempt integer:=0;
begin
 if not private.friend_packs_open() or not private.friend_pack_member(m) then return null; end if;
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
create function private.friend_welcome() returns trigger language plpgsql security definer set search_path='' as $$
declare invite text;
begin
 if not exists(select from private.friend_pack_program f join auth.users u on u.id=new.user_id and u.created_at>=f.enabled_since)
 or exists(select from private.friend_invites where member=new.user_id) then return null; end if;
 invite:=private.friend_invite(new.user_id);
 if invite is not null then
  insert into private.social_notifications(recipient_id,type,title,href,group_key,dedupe_key)
  values(new.id,'account','Your referral code is '||invite||'. Invite a friend and each get a Standard 9-card pack when they verify their account.',
   '/profile/referrals','Refer a friend','friend-welcome:'||new.user_id) on conflict(dedupe_key) do nothing;
 end if;
 return null;
end $$;
create trigger friend_welcome after insert or update of handle on private.social_profiles for each row execute function private.friend_welcome();

create function commercial_billing.my_friend_invite() returns text language sql security definer set search_path='' as $$
 select case when commercial_billing.reward_member(auth.uid()) then private.friend_invite(auth.uid()) end
$$;
create function private.friend_code_available(invite text,region text) returns boolean language sql stable security definer set search_path='' as $$
 select private.friend_packs_open() and region=any(array['NSW','VIC','QLD','TAS']) and exists(
  select from private.friend_invites i where i.code=upper(invite) and private.friend_pack_member(i.member) and private.public_phone_verified(i.member))
$$;
create function private.bind_friend_pack(m uuid,invite text,reward_sport text) returns boolean language sql security definer set search_path='' as $$
 with bound as (
  insert into private.friend_pack_claims(joined,sponsor,sport)
  select m,i.member,reward_sport from private.friend_invites i join auth.users u on u.id=m
  join public.profiles p on p.id=u.id
  where i.code=upper(invite) and i.member<>m and u.created_at>=i.issued_at and u.created_at>=clock_timestamp()-interval '10 minutes'
  and u.deleted_at is null and reward_sport in ('afl','nrl','nfl') and private.friend_pack_member(m)
  and private.friend_code_available(i.code,p.state)
  and not exists(select from private.referral_signups where joined=m)
  on conflict(joined) do nothing returning id)
 select exists(select from bound)
$$;

-- The existing five-minute delivery worker can recover after a closed browser, outage or exhausted draw.
create function commercial_billing.friend_pack_pending() returns table(id uuid) language sql stable security definer set search_path='' as $$
 select c.id from private.friend_pack_claims c join private.verified_phone_claims v on v.user_id=c.joined
 join auth.users u on u.id=c.joined and u.email_confirmed_at is not null
 where private.friend_packs_open() and c.issuance_txid is null and c.retry_after<=statement_timestamp()
 order by c.retry_after,c.id limit 30
$$;
create function commercial_billing.defer_friend_pack(k uuid) returns void language sql security definer set search_path='' as $$
 update private.friend_pack_claims set retry_after=now()+interval '10 minutes' where id=k and issuance_txid is null and auth.uid() is null
$$;
create function private.friend_delivery_eligible(m uuid,terms text,privacy text) returns boolean language sql stable set search_path='' as $$
 select private.friend_pack_member(m) and private.public_phone_verified(m) and exists(
 select from public.profiles p join auth.users u on u.id=p.id
 where p.id=m and p.accepted_version=terms and u.deleted_at is null and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
 and (u.banned_until is null or u.banned_until<=now())
 and (select e.granted and e.version=privacy from private.consent_events e where e.user_id=m and e.purpose='privacy' order by e.created_at desc,e.id desc limit 1)
 and (select r.approved and not r.preview_community_only and r.minimum_age=18 and r.review_at>now() from private.region_policies r
      where r.country=p.country and r.state=p.state and r.effective_from<=now() and r.effective_to>now() order by r.effective_from desc,r.id desc limit 1))
 and not exists(select from private.social_profiles where user_id=m and status not in ('active','restricted'))
$$;
-- Prior campaigns and the fixed offer share one verification fingerprint even when
-- a mobile is reassigned. Serialize only competing rewards for that fingerprint.
create function private.protect_prior_referral() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(encode(new.phone_fingerprint,'hex'),76109));
 if exists(select from private.friend_pack_claims where phone_key=new.phone_fingerprint) then return null; end if;
 return new;
end $$;
create trigger protect_prior_referral before insert on private.referral_spins for each row execute function private.protect_prior_referral();

create function commercial_billing.reserve_friend_pair(k uuid,terms text,privacy text) returns jsonb language plpgsql security definer set search_path='' as $$
declare c private.friend_pack_claims; fingerprint bytea;
begin
 if auth.uid() is not null or not exists(select from private.friend_pack_program where enabled_since<=now() for share)
 or not exists(select from private.referral_policy where enabled for share) then return null; end if;
 select * into c from private.friend_pack_claims where id=k and issuance_txid is null and retry_after<=now() for update skip locked;
 if not found then return null; end if;
 if not private.friend_delivery_eligible(c.joined,terms,privacy) or not private.friend_delivery_eligible(c.sponsor,terms,privacy) then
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
 return jsonb_build_object('sponsor',c.sponsor,'joined',c.joined,'sport',c.sport);
end $$;

alter table commercial_billing.packs add column friend_claim uuid references private.friend_pack_claims(id);
create unique index one_friend_pack_per_recipient on commercial_billing.packs(friend_claim,member_id) where friend_claim is not null;
alter table commercial_billing.packs drop constraint commercial_pack_price_origin;
alter table commercial_billing.packs add constraint commercial_pack_price_origin check (
 (friend_claim is null and (
 (referral_spin_id is null and core_reward_id is null and award_id is null and award_index is null and price>0) or
 (referral_spin_id is null and core_reward_id is null and award_id is not null and award_index is not null and award_index between 0 and 19 and price=0 and funding='[]'::jsonb) or
 (referral_spin_id is null and core_reward_id is not null and core_reward_id=id and award_id is null and award_index is null and price=0 and funding='[]'::jsonb) or
 (referral_spin_id is not null and referral_spin_id=id and core_reward_id is null and award_id is null and award_index is null and price=0 and funding='[]'::jsonb))) or
 (friend_claim is not null and referral_spin_id is null and core_reward_id is null and award_id is null and award_index is null and price=0 and funding='[]'::jsonb
 and request=friend_claim and product->>'type' is not distinct from 'STANDARD' and product->>'cards' is not distinct from '9')
);
create function private.friend_pack_origin() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' then
  if new.friend_claim is distinct from old.friend_claim then raise exception 'Referral origin is immutable'; end if;
  return new;
 end if;
 if new.friend_claim is not null and (new.opened_at is not null or new.issuance_txid<>txid_current() or not exists(
 select from private.friend_pack_claims c where c.id=new.friend_claim and c.issuance_txid=txid_current()
 and new.member_id in(c.sponsor,c.joined) and c.sport=new.product->>'sport')) then raise exception 'Verified referral pair required'; end if;
 return new;
end $$;
create trigger friend_pack_origin before insert or update of friend_claim on commercial_billing.packs for each row execute function private.friend_pack_origin();
create function private.friend_pair_complete() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (select count(*) from commercial_billing.packs p where p.friend_claim=new.id and p.member_id in(new.sponsor,new.joined)
 and 9=(select count(*) from commercial_billing.cards c where c.pack=p.id and c.owner_id=p.member_id and exists(
 select from commercial_billing.ownership_events e where e.card=c.id and e.to_member=p.member_id and e.reference='pack:'||p.id::text)))<>2
 then raise exception 'Both complete Standard packs required'; end if;
 insert into private.social_notifications(recipient_id,type,title,href,group_key,dedupe_key)
 select s.id,'account','Your referral Standard 9-card pack is ready in My Packs.','/profile/referrals?packs='||new.sport,
 'Refer a friend','friend-pack:'||new.id||':'||s.user_id from private.social_profiles s where s.user_id in(new.sponsor,new.joined)
 on conflict(dedupe_key) do nothing;
 return null;
end $$;
create constraint trigger friend_pair_complete after update of issuance_txid on private.friend_pack_claims
 deferrable initially deferred for each row when(new.issuance_txid is not null) execute function private.friend_pair_complete();

revoke all on function private.friend_packs_open(),private.friend_pack_member(uuid),private.friend_invite(uuid),private.friend_welcome(),private.protect_prior_referral(),
 commercial_billing.my_friend_invite(),private.friend_code_available(text,text),private.bind_friend_pack(uuid,text,text),
 commercial_billing.friend_pack_pending(),commercial_billing.defer_friend_pack(uuid),private.friend_delivery_eligible(uuid,text,text),
 commercial_billing.reserve_friend_pair(uuid,text,text),private.friend_pack_origin(),private.friend_pair_complete()
 from public,anon,authenticated,service_role,docked_app,docked_commercial_app,docked_beta_app;
grant execute on function private.friend_packs_open(),private.friend_code_available(text,text),private.bind_friend_pack(uuid,text,text) to docked_app;
grant execute on function commercial_billing.my_friend_invite(),commercial_billing.friend_pack_pending(),commercial_billing.defer_friend_pack(uuid),
 commercial_billing.reserve_friend_pair(uuid,text,text) to docked_commercial_app;

-- Refuse to replace an issuance guard that has changed since this migration was reviewed.
do $$ begin
 if (select md5(replace(prosrc,E'\r','')) from pg_proc where oid='commercial_billing.card_guard()'::regprocedure)
    is distinct from '9a1786ac8c901d1454b149f40cb7e646' then raise exception 'Unexpected existing card issuance guard'; end if;
end $$;

create or replace function commercial_billing.card_guard() returns trigger language plpgsql set search_path='' as $$
declare
 d commercial_billing.definitions; p commercial_billing.packs; c commercial_billing.control;
 expiry_key text := 'validUntil';
begin
 if tg_op='UPDATE' then
  if (to_jsonb(new)-array['owner_id','locked'])<>(to_jsonb(old)-array['owner_id','locked']) then raise exception 'Permanent card identity immutable'; end if;
 else
  select * into strict c from commercial_billing.lock_control();
  if not c.issuance_enabled then raise exception 'Permanent issuance disabled'; end if;
  select * into strict p from commercial_billing.packs where id=new.pack for update;
  select * into strict d from commercial_billing.definitions where id=new.definition for update;
  if p.core_reward_id=p.id and c.rolling_core_enabled and c.approvals ? 'dailyCoreValidUntil'
     and p.price=0 and p.funding='[]'::jsonb and p.product->>'id'='daily-core-3' and d.rarity='CORE'
  then
   -- Plan the restricted evidence query only for a candidate daily Core issuance.
   if exists(select 1 from commercial_billing.core_rewards r where r.id=p.id and r.member_id=p.member_id
       and r.sport=p.product->>'sport' and r.origin='daily' and r.card_count=3 and starts_with(r.claim_key,'rolling:')
       and r.issued_txid=txid_current())
   then expiry_key:='dailyCoreValidUntil'; end if;
  elsif p.friend_claim is not null then
   -- The pack insert trigger binds both recipients, the sport and this transaction.
   expiry_key:='referralPackValidUntil';
  elsif p.referral_spin_id=p.id and p.price=0 and p.funding='[]'::jsonb
     and p.product->>'type'='STANDARD' and p.product->>'cards' in ('1','3','9')
     and commercial_billing.current_round_one_pack(p.id)
  then expiry_key:='referralPackValidUntil';
  elsif p.award_id is not null and (c.environment='commercial' or c.approvals ? 'ownerPackAwardValidUntil')
  then
   if p.core_reward_id is not null or p.price<>0 or p.funding<>'[]'::jsonb or not exists(
    select 1 from commercial_billing.pack_awards a where a.id=p.award_id and a.member_id=p.member_id
      and a.issuance_txid=txid_current() and a.products->p.award_index=p.product)
   then raise exception 'Validated Owner pack award required'; end if;
   expiry_key:='ownerPackAwardValidUntil';
  elsif p.price>0 and p.core_reward_id is null and p.award_id is null and c.approvals ? 'paidPackValidUntil'
     and p.product->>'type' in ('STANDARD','PREMIUM') and p.product->>'sport' in ('afl','nfl','nrl')
     and p.product->>'cards' in ('1','3','9') and p.product->>'priceCredits'=p.price::text
     and jsonb_array_length(p.funding)>0
  then expiry_key:='paidPackValidUntil';
  end if;
  if c.policy_version<>'commercial-closed-loop-2026-11-01-v1'
   or coalesce((c.approvals->>expiry_key)::timestamptz,'-infinity')<=clock_timestamp()
   or exists(select 1 from unnest(array['owner','legal','googlePlay','privacy','retention','refundRecovery','playerRights','supplyReconciliation']) k where coalesce(length(c.approvals->>k),0)<8)
   or exists(select 1 from unnest(array['withdrawals','prizes','paidEntry','nba']) k where c.approvals->k is distinct from 'false'::jsonb)
  then raise exception 'Commercial approvals required'; end if;
  if p.issuance_txid<>txid_current() or p.opened_at is not null or p.member_id<>new.owner_id
   or p.product->>'sport' is distinct from d.sport or new.slot>=(p.product->>'cards')::int
   or p.draw_evidence->new.slot->>'rarity' is distinct from d.rarity
   then raise exception 'Card must match the current purchased pack and committed draw'; end if;
  if exists(select 1 from commercial_billing.cards x join commercial_billing.definitions y on y.id=x.definition where x.pack=p.id and y.player_id=d.player_id)
   then raise exception 'Duplicate pack player'; end if;
  if not d.approved or new.serial<>d.issued+1 or new.serial>d.lifetime_cap then raise exception 'Supply exhausted or definition not approved'; end if;
  update commercial_billing.definitions set issued=new.serial where id=d.id;
 end if; return new;
end $$;
