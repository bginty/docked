-- No promotion is created by this migration. The existing policy switch is
-- the emergency stop for both entries and collection. Normal closure is
-- derived from the campaign deadline/cap and preserves earned prizes.
lock table private.referral_policy in access exclusive mode;
do $$ begin
 if exists(select from private.referral_policy where enabled) then
  raise exception 'Pause referrals before installing campaign controls';
 end if;
end $$;

create table private.referral_campaigns(
 version text primary key check(version ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
 opens_at timestamptz not null,
 closes_at timestamptz not null,
 published_at timestamptz not null,
 rules_path text not null check(length(rules_path)<=250 and rules_path ~ '^/[a-z0-9][a-z0-9._-]*(/[a-z0-9][a-z0-9._-]*)*$'),
 states text[] not null check(array_ndims(states)=1 and cardinality(states) between 1 and 8
  and array_position(states,null) is null and states <@ array['ACT','NSW','NT','QLD','SA','TAS','VIC','WA']),
 qualification_limit integer not null check(qualification_limit>0),
 qualified_count integer not null default 0 check(qualified_count between 0 and qualification_limit),
 check(isfinite(published_at) and isfinite(opens_at) and isfinite(closes_at) and published_at<=opens_at and opens_at<closes_at),
 exclude using gist (tstzrange(opens_at,closes_at,'[)') with &&)
);
alter table private.referral_campaigns enable row level security;
revoke all on private.referral_campaigns from public,anon,authenticated,service_role,docked_app,docked_commercial_app,docked_beta_app;
alter table private.referral_signups add column campaign_version text references private.referral_campaigns(version);
create index referral_signups_by_campaign on private.referral_signups(campaign_version) where campaign_version is not null;

-- Preserve the terms used to admit a referral. Changes require a new period.
create trigger referral_campaign_rules_immutable before update of
 version,opens_at,closes_at,published_at,rules_path,states,qualification_limit on private.referral_campaigns
 for each row execute function operations.immutable();
create trigger referral_campaign_no_delete before delete on private.referral_campaigns
 for each row execute function operations.immutable();
create trigger referral_campaign_no_truncate before truncate on private.referral_campaigns
 for each statement execute function operations.immutable();

create function private.referral_campaign_status() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('version',c.version,'rulesPath',c.rules_path,
  'opensAt',c.opens_at,'closesAt',c.closes_at,'states',c.states,'limit',c.qualification_limit,
  'open',policy.enabled and c.opens_at<=statement_timestamp() and statement_timestamp()<c.closes_at
     and c.qualified_count<c.qualification_limit)
 from private.referral_campaigns c cross join private.referral_policy policy
 where c.published_at<=statement_timestamp()
 order by case when c.closes_at<=statement_timestamp() then 2 when c.opens_at>statement_timestamp() then 1 else 0 end,
   case when c.opens_at>statement_timestamp() then c.opens_at end, c.opens_at desc limit 1
$$;
create or replace function private.referral_program_open() returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((private.referral_campaign_status()->>'open')::boolean,false)
$$;

create function private.referral_campaign_member(p_member uuid,p_states text[]) returns boolean
language sql stable set search_path='' as $$
 select exists(select from public.profiles p where p.id=p_member and p.country='AU' and p.state=any(p_states)
  and p.disabled_at is null and p.age_attested and launch_transition.identity_allowed(p_member)
  and not exists(select from private.roles r where r.user_id=p_member))
$$;

create function private.referral_code_available(p_code text,p_state text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from private.referral_codes code,private.referral_campaigns c,private.referral_policy policy
  where code.code=p_code and policy.enabled and c.opens_at<=statement_timestamp() and statement_timestamp()<c.closes_at
  and c.qualified_count<c.qualification_limit and (p_state is null or p_state=any(c.states))
  and private.referral_campaign_member(code.member,c.states) and private.public_phone_verified(code.member))
$$;
create or replace function private.referral_code_available(p_code text) returns boolean
language sql stable security definer set search_path='' as $$
 select private.referral_code_available(p_code,null)
$$;

create function private.bind_signup_referral(p_joined uuid,p_code text,p_version text) returns boolean
language sql security definer set search_path='' as $$
 with bound as (
 insert into private.referral_signups(joined,sponsor,weights,campaign_version)
 select u.id,code.member,policy.weights,c.version from private.referral_codes code
 join auth.users u on u.id=p_joined and u.created_at>=code.issued_at and u.deleted_at is null
 cross join private.referral_policy policy cross join private.referral_campaigns c
 where policy.enabled and c.version=p_version and c.opens_at<=clock_timestamp() and c.closes_at>clock_timestamp()
 and c.qualified_count<c.qualification_limit and code.code=p_code and code.member<>u.id
 and private.referral_campaign_member(code.member,c.states) and private.public_phone_verified(code.member)
 and private.referral_campaign_member(u.id,c.states)
 and u.created_at>=c.opens_at and u.created_at>=clock_timestamp()-interval '10 minutes'
 on conflict(joined) do nothing returning joined)
 select exists(select from bound)
$$;
-- Old app bytes cannot silently bind a new signup to rules the user never saw.
create or replace function private.bind_signup_referral(p_joined uuid,p_code text) returns boolean
language sql security definer set search_path='' as $$ select false $$;

create or replace function private.qualify_referrals(p_actor uuid,p_as_sponsor boolean,p_terms text,p_privacy text) returns void
language plpgsql security definer set search_path='' as $$
declare campaign private.referral_campaigns%rowtype; candidate record; secret uuid; inserted boolean;
begin
 if p_actor is null or p_actor is distinct from auth.uid() then return; end if;
 select phone_pepper into secret from private.referral_policy where enabled for share;
 if not found then return; end if;
 for candidate in
  select s.joined,s.sponsor,s.campaign_version,
   sha256(convert_to(secret::text||':'||c.canonical_phone||':'||secret::text,'UTF8')) fingerprint
  from private.referral_signups s join private.verified_phone_claims c on c.user_id=s.joined
  where (case when p_as_sponsor then s.sponsor=p_actor else s.joined=p_actor end)
   and not exists(select from private.referral_spins spin where spin.joined=s.joined)
   and commercial_billing.market_party_allowed(p_actor,s.joined,p_terms,p_privacy)
   and commercial_billing.market_party_allowed(p_actor,s.sponsor,p_terms,p_privacy)
   and not exists(select from private.owner_customer_restrictions r where r.user_id in(s.joined,s.sponsor) and r.restricted_at is not null)
   and not exists(select from commercial_billing.recovery_cases h where h.member_id in(s.joined,s.sponsor) and h.state='OPEN')
  order by s.recorded_at,s.joined
 loop
  if candidate.campaign_version is not null then
   -- Concurrent qualifiers serialize on just this campaign. Check the clock
   -- after the lock so a request waiting across closing cannot earn a prize.
   select * into strict campaign from private.referral_campaigns where version=candidate.campaign_version for no key update;
   if clock_timestamp()<campaign.opens_at or clock_timestamp()>=campaign.closes_at
    or campaign.qualified_count>=campaign.qualification_limit
    or not private.referral_campaign_member(candidate.joined,campaign.states)
    or not private.referral_campaign_member(candidate.sponsor,campaign.states) then continue; end if;
  end if;
  inserted:=false;
  insert into private.referral_spins(joined,phone_fingerprint) values(candidate.joined,candidate.fingerprint)
   on conflict do nothing returning true into inserted;
  if inserted and candidate.campaign_version is not null then
   update private.referral_campaigns set qualified_count=qualified_count+1 where version=candidate.campaign_version;
  end if;
 end loop;
end $$;

create or replace function commercial_billing.referral_panel(p_terms text,p_privacy text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare m uuid:=auth.uid(); schedule private.referral_policy%rowtype; own_code text; n integer; first_spin jsonb;
 campaign private.referral_campaigns%rowtype;
begin
 select * into strict schedule from private.referral_policy where singleton for share;
 if not schedule.enabled then return jsonb_build_object('enabled',false); end if;
 if not commercial_billing.market_party_allowed(m,m,p_terms,p_privacy) then raise exception 'Member unavailable'; end if;
 perform private.qualify_referrals(m,true,p_terms,p_privacy);
 select * into campaign from private.referral_campaigns c where c.opens_at<=clock_timestamp() and clock_timestamp()<c.closes_at
  and c.qualified_count<c.qualification_limit and private.referral_campaign_member(m,c.states);
 if found then
  insert into private.referral_codes(member) values(m) on conflict(member) do nothing;
  select code into strict own_code from private.referral_codes where member=m;
 end if;
 select count(*) into n from private.referral_spins t join private.referral_signups s using(joined)
  where s.sponsor=m and t.pack is null;
 if own_code is null and n=0 then return jsonb_build_object('enabled',false); end if;
 select jsonb_build_object('id',t.id,'weights',s.weights) into first_spin
  from private.referral_spins t join private.referral_signups s using(joined)
  where s.sponsor=m and t.pack is null order by t.granted_at,t.id limit 1;
 return jsonb_build_object('enabled',true,'code',own_code,'campaignVersion',campaign.version,
  'available',n,'next',first_spin,'weights',schedule.weights);
end $$;

revoke all on function private.referral_campaign_status(),private.referral_campaign_member(uuid,text[]),
 private.referral_code_available(text,text),private.bind_signup_referral(uuid,text,text)
 from public,anon,authenticated,service_role,docked_app,docked_commercial_app,docked_beta_app;
grant execute on function private.referral_campaign_status(),private.referral_code_available(text,text),
 private.bind_signup_referral(uuid,text,text) to docked_app;
