-- Install with the promotion closed. This creates no campaign, pack or email.
lock table private.referral_policy in access exclusive mode;
do $$ begin
 if exists(select from private.referral_policy where enabled) then
  raise exception 'Pause referrals before installing automatic delivery';
 end if;
end $$;

alter table private.referral_campaigns add constraint round_one_approved_terms check (
 version <> 'round-one-2027' or (
  qualification_limit=100 and closes_at=timestamptz '2027-03-22 00:00:00+11'
  and states @> array['NSW','VIC','QLD','TAS'] and cardinality(states)=4
  and rules_path='/rewards/round-one-2027'
 )
);
alter table private.referral_codes add column reward_sport text check(reward_sport in ('afl','nrl','nfl'));
create table private.referral_round_one_awards (
 spin uuid primary key references private.referral_spins(id),
 sport text not null check(sport in ('afl','nrl','nfl')),
 allocation_txid bigint, retry_after timestamptz,
 mail_state text not null default 'pending' check(mail_state in ('pending','dispatching','accepted','review')),
 mail_claim uuid, mail_updated_at timestamptz
);
alter table private.referral_round_one_awards enable row level security;
revoke all on private.referral_round_one_awards from public,anon,authenticated,service_role,docked_app,docked_commercial_app,docked_beta_app;

-- Save the actual member's preference when they prepare their invite. Existing
-- codes acquired under other terms need a selection before they can be used.
create function commercial_billing.referral_sport(p_sport text) returns void language plpgsql security definer set search_path='' as $$
begin
 if p_sport not in ('afl','nfl','nrl') or p_sport is null or not private.active_member_session() then raise exception 'Select an eligible reward sport'; end if;
 update private.referral_codes set reward_sport=p_sport where member=auth.uid() and reward_sport is distinct from p_sport;
end $$;

create function private.freeze_referral_reward_sport() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.campaign_version='round-one-2027' then
  select reward_sport into strict new.reward_sport from private.referral_codes where member=new.sponsor;
  if new.reward_sport is null then return null; end if;
 end if;
 return new;
end $$;
alter table private.referral_signups add column reward_sport text check(reward_sport in ('afl','nrl','nfl'));
create trigger freeze_referral_reward_sport before insert on private.referral_signups
 for each row execute function private.freeze_referral_reward_sport();
create function private.queue_round_one_award() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into private.referral_round_one_awards(spin,sport)
 select new.id,s.reward_sport from private.referral_signups s where s.joined=new.joined and s.campaign_version='round-one-2027';
 return null;
end $$;
create trigger queue_round_one_award after insert on private.referral_spins for each row execute function private.queue_round_one_award();

-- The worker receives only keys for committed, server-drawn awards. It never
-- sets customer JWT claims. Each award uses its own allocation transaction.
create function commercial_billing.round_one_pending() returns table(spin uuid) language sql stable security definer set search_path='' as $$
 select a.spin from private.referral_round_one_awards a join private.referral_spins t on t.id=a.spin
 where t.pack is null and coalesce(a.retry_after,'-infinity')<=statement_timestamp()
 and exists(select from private.referral_policy where enabled)
 order by a.retry_after nulls first,t.granted_at,t.id limit 100
$$;
create function commercial_billing.defer_round_one_award(p_spin uuid) returns void
language sql security definer set search_path='' as $$
 update private.referral_round_one_awards a set retry_after=clock_timestamp()+interval '10 minutes'
 from private.referral_spins t where a.spin=p_spin and t.id=a.spin and t.pack is null and auth.uid() is null
$$;
create function commercial_billing.reserve_round_one_award(p_spin uuid,p_terms text,p_privacy text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare award record; qty int;
begin
 if auth.uid() is not null or not exists(select from private.referral_policy where enabled for share) then return null; end if;
 select a.sport,t.draw,t.pack,s.sponsor,c.states into award from private.referral_round_one_awards a
 join private.referral_spins t on t.id=a.spin join private.referral_signups s using(joined)
 join private.referral_campaigns c on c.version=s.campaign_version
 where a.spin=p_spin and c.version='round-one-2027' and s.weights=array[5,3,1] for update of t skip locked;
 if not found or award.pack is not null then return null; end if;
 if not private.referral_campaign_member(award.sponsor,award.states) or not private.public_phone_verified(award.sponsor)
 or not exists(select from public.profiles p join auth.users u on u.id=p.id where p.id=award.sponsor
 and p.accepted_version=p_terms and u.deleted_at is null and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
 and (u.banned_until is null or u.banned_until<=statement_timestamp())
 and (select c.granted and c.version=p_privacy from private.consent_events c where c.user_id=p.id and c.purpose='privacy' order by c.created_at desc,c.id desc limit 1)
 and (select r.approved and not r.preview_community_only and r.minimum_age=18 and r.review_at>statement_timestamp()
      from private.region_policies r where r.country=p.country and r.state=p.state and r.effective_from<=statement_timestamp()
       and r.effective_to>statement_timestamp() order by r.effective_from desc,r.id desc limit 1))
 or exists(select from private.owner_customer_restrictions where user_id=award.sponsor and restricted_at is not null)
 or exists(select from private.social_profiles where user_id=award.sponsor and status not in ('active','restricted'))
 or exists(select from commercial_billing.recovery_cases where member_id=award.sponsor and state='OPEN')
 then raise exception 'Award held for eligibility review'; end if;
 qty:=(array[1,3,1,3,1,9,1,3,1])[award.draw+1];
 if qty is null then raise exception 'Invalid stored Standard outcome'; end if;
 update private.referral_round_one_awards set allocation_txid=txid_current() where spin=p_spin;
 update private.referral_spins set standard_sport=award.sport,standard_size=qty,standard_txid=txid_current() where id=p_spin;
 return jsonb_build_object('id',p_spin,'member',award.sponsor,'sport',award.sport,'count',qty,'slot',award.draw,'type','STANDARD');
end $$;

create or replace function private.bind_standard_referral_pack() returns trigger language plpgsql security definer set search_path='' as $$
declare qty integer:=(new.product->>'cards')::integer; automatic private.referral_round_one_awards%rowtype;
begin
 if new.referral_spin_id is null then return null; end if;
 select * into automatic from private.referral_round_one_awards where spin=new.referral_spin_id;
 if found then
  if new.product->>'sport' is distinct from automatic.sport or
    (new.member_id is distinct from auth.uid() and (auth.uid() is not null or automatic.allocation_txid is distinct from txid_current())) then
    raise exception 'Current automatic award required';
  end if;
 elsif new.member_id is distinct from auth.uid() then raise exception 'Member referral required'; end if;
 if new.product->>'type' is distinct from 'STANDARD' or new.opened_at is not null or new.issuance_txid<>txid_current()
    or new.request<>new.referral_spin_id or new.product->>'configurationHash' is null or jsonb_array_length(new.draw_evidence)<>qty
 then raise exception 'Exact Standard referral pack required'; end if;
 update private.referral_spins t set pack=new.id,redeemed_at=clock_timestamp()
 from private.referral_signups s where t.id=new.referral_spin_id and s.joined=t.joined and s.sponsor=new.member_id
 and t.standard_txid=txid_current() and t.standard_sport=new.product->>'sport' and t.standard_size=qty and t.pack is null;
 if not found then raise exception 'Current referral reservation required'; end if;
 return null;
end $$;

-- Each invocation returns at most one committed sealed award. A provider timeout
-- leaves it fenced for manual reconciliation. Never resend an ambiguous email.
create function public.docked_round_one_mail(p_action text,p_claim uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare selected record;
begin
 if p_claim is null then raise exception 'Mail claim required'; end if;
 if p_action='claim' then
  if not exists(select from private.referral_policy where enabled for share) then return null; end if;
  select a.spin,a.sport,p.product->>'cards' qty,u.email into selected from private.referral_round_one_awards a
  join private.referral_spins t on t.id=a.spin join commercial_billing.packs p on p.id=t.pack and p.referral_spin_id=a.spin
  join auth.users u on u.id=p.member_id join public.profiles m on m.id=u.id
  where a.mail_state='pending' and u.email_confirmed_at is not null and nullif(u.email,'') is not null
   and u.deleted_at is null and m.disabled_at is null order by t.granted_at,a.spin limit 1 for update of a skip locked;
  if not found then
   if exists(select from private.referral_round_one_awards where mail_state='review'
     or (mail_state='dispatching' and mail_updated_at<clock_timestamp()-interval '10 minutes')) then
    raise exception 'Winner email requires reconciliation';
   end if;
   return null;
  end if;
  update private.referral_round_one_awards set mail_state='dispatching',mail_claim=p_claim,mail_updated_at=clock_timestamp() where spin=selected.spin;
  return to_jsonb(selected);
 elsif p_action in ('accepted','review') then
  update private.referral_round_one_awards set mail_state=p_action,mail_updated_at=clock_timestamp() where mail_claim=p_claim and mail_state='dispatching';
  if not found then raise exception 'Unknown mail claim'; end if;
  return jsonb_build_object('state',p_action);
 end if;
 raise exception 'Invalid mail operation';
end $$;
create unique index referral_round_one_mail_claim on private.referral_round_one_awards(mail_claim) where mail_claim is not null;
revoke all on function commercial_billing.referral_sport(text),private.freeze_referral_reward_sport(),private.queue_round_one_award(),
 commercial_billing.round_one_pending(),commercial_billing.defer_round_one_award(uuid),commercial_billing.reserve_round_one_award(uuid,text,text),public.docked_round_one_mail(text,uuid)
 from public,anon,authenticated,service_role,docked_app,docked_commercial_app,docked_beta_app;
grant execute on function commercial_billing.referral_sport(text),commercial_billing.round_one_pending(),commercial_billing.defer_round_one_award(uuid),commercial_billing.reserve_round_one_award(uuid,text,text) to docked_commercial_app;
grant execute on function public.docked_round_one_mail(text,uuid) to service_role;

alter table private.referral_round_one_awards add column revealed_at timestamptz;
create function commercial_billing.round_one_panel(p_terms text,p_privacy text,p_sport text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare panel jsonb; prize jsonb; issued integer; pending integer;
begin
 panel:=commercial_billing.referral_panel(p_terms,p_privacy);
 if not exists(select from private.referral_policy where enabled)
    or not commercial_billing.reward_member(auth.uid()) then return panel; end if;
 if panel->>'campaignVersion'='round-one-2027' and panel->>'code' is not null then
  perform commercial_billing.referral_sport(p_sport);
 end if;
 select count(*) filter(where t.pack is not null),count(*) filter(where t.pack is null) into issued,pending
 from private.referral_round_one_awards a join private.referral_spins t on t.id=a.spin join private.referral_signups s using(joined)
 where s.sponsor=auth.uid() and a.revealed_at is null;
 if issued=0 and pending=0 and panel->>'campaignVersion' is distinct from 'round-one-2027' then return panel; end if;
 select jsonb_build_object('id',a.spin,'weights',s.weights,'sport',a.sport) into prize
 from private.referral_round_one_awards a join private.referral_spins t on t.id=a.spin join private.referral_signups s using(joined)
 where s.sponsor=auth.uid() and a.revealed_at is null and t.pack is not null order by t.granted_at,t.id limit 1;
 if prize is null and panel->'next'->>'id' is not null and not exists(select from private.referral_round_one_awards where spin=(panel->'next'->>'id')::uuid) then
  return panel;
 end if;
 return panel || jsonb_build_object('enabled',true,'automatic',true,'next',prize,'available',issued,'pending',pending,'weights',array[5,3,1]);
end $$;

create function commercial_billing.reveal_round_one_pack(p_spin uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if not commercial_billing.reward_member(auth.uid()) or not exists(select from private.referral_policy where enabled) then return null; end if;
 select jsonb_build_object('id',t.pack,'sport',a.sport,'count',(p.product->>'cards')::int,'type','STANDARD','slot',t.draw)
 into result from private.referral_round_one_awards a join private.referral_spins t on t.id=a.spin
 join commercial_billing.packs p on p.id=t.pack and p.referral_spin_id=a.spin
 where a.spin=p_spin and p.member_id=auth.uid();
 if found then update private.referral_round_one_awards set revealed_at=coalesce(revealed_at,clock_timestamp()) where spin=p_spin; end if;
 return result;
end $$;
revoke all on function commercial_billing.round_one_panel(text,text,text),commercial_billing.reveal_round_one_pack(uuid) from public,anon,authenticated,service_role,docked_app,docked_commercial_app,docked_beta_app;
grant execute on function commercial_billing.round_one_panel(text,text,text),commercial_billing.reveal_round_one_pack(uuid) to docked_commercial_app;

create or replace function private.referral_code_available(p_code text,p_state text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from private.referral_codes code,private.referral_campaigns c,private.referral_policy policy
  where code.code=p_code and policy.enabled and c.opens_at<=statement_timestamp() and statement_timestamp()<c.closes_at
  and c.qualified_count<c.qualification_limit and (p_state is null or p_state=any(c.states))
  and (c.version<>'round-one-2027' or code.reward_sport is not null)
  and private.referral_campaign_member(code.member,c.states) and private.public_phone_verified(code.member))
$$;
create function private.round_one_rules_opening() returns timestamptz
language sql stable security definer set search_path='' as $$
 select opens_at from private.referral_campaigns where version='round-one-2027' and published_at<=statement_timestamp()
$$;
revoke all on function private.round_one_rules_opening() from public,anon,authenticated,service_role,docked_app,docked_commercial_app,docked_beta_app;
grant execute on function private.round_one_rules_opening() to docked_app;
