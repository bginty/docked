-- Free promotional custody uses the commercial pack and card ledgers. Existing
-- finite editions retain their exact caps. No cards or claims are created here.
alter table commercial_billing.control add column daily_core_enabled boolean not null default false;
alter table commercial_billing.definitions drop constraint definitions_rarity_check;
alter table commercial_billing.definitions alter column lifetime_cap drop not null;
alter table commercial_billing.definitions add constraint definitions_rarity_cap_class check (
 (rarity = 'CORE' and lifetime_cap is null) or
 (rarity in ('RARE','ELITE','ULTRA_RARE','LEGENDARY','ICON') and lifetime_cap is not null)
);

create table commercial_billing.core_rewards (
 id uuid primary key default gen_random_uuid(),
 member_id uuid not null references commercial_billing.accounts,
 origin text not null check (origin in ('daily','referral')),
 claim_key text not null check (length(claim_key) between 1 and 128),
 sport text not null check (sport in ('afl','nfl','nrl')),
 card_count integer not null check (card_count in (1,3,9) and (origin <> 'daily' or card_count=3)),
 issued_txid bigint not null default txid_current(),
 created_at timestamptz not null default clock_timestamp(),
 unique(member_id,origin,claim_key)
);
alter table commercial_billing.core_rewards enable row level security;
revoke all on commercial_billing.core_rewards from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;
create trigger immutable before update or delete on commercial_billing.core_rewards for each row execute function commercial_billing.immutable();
create trigger no_truncate before truncate on commercial_billing.core_rewards for each statement execute function commercial_billing.immutable();

alter table commercial_billing.packs add column core_reward_id uuid references commercial_billing.core_rewards;
alter table commercial_billing.packs drop constraint commercial_pack_price_origin;
alter table commercial_billing.packs add constraint commercial_pack_price_origin check (
 (core_reward_id is null and award_id is null and award_index is null and price>0) or
 (core_reward_id is null and award_id is not null and award_index is not null and award_index between 0 and 19 and price=0 and funding='[]'::jsonb) or
 (core_reward_id is not null and core_reward_id=id and award_id is null and award_index is null and price=0 and funding='[]'::jsonb)
);

create function commercial_billing.core_reward_pack_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.core_reward_id is not null and not exists (
   select 1 from commercial_billing.core_rewards r where r.id=new.core_reward_id and r.member_id=new.member_id
    and r.issued_txid=txid_current() and new.issuance_txid=txid_current() and new.opened_at is null
    and r.sport=new.product->>'sport' and r.card_count::text=new.product->>'cards' and new.product->>'type'='CORE'
 ) then raise exception 'Current Core reward required'; end if;
 return new;
end $$;
create trigger core_reward_pack_origin before insert on commercial_billing.packs for each row execute function commercial_billing.core_reward_pack_guard();

create function commercial_billing.core_reward_card_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (select rarity='CORE' from commercial_billing.definitions where id=new.definition)
   is distinct from (select core_reward_id is not null from commercial_billing.packs where id=new.pack)
 then raise exception 'Core cards require Core reward packs'; end if;
 return new;
end $$;
create trigger core_reward_card_origin before insert on commercial_billing.cards for each row execute function commercial_billing.core_reward_card_guard();

create function commercial_billing.reward_member(p_member uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not distinct from p_member and p_member is not null
 and launch_transition.identity_allowed(p_member)
 and exists (select 1 from auth.sessions s where s.user_id=p_member and s.id::text=auth.jwt()->>'session_id'
  and (s.not_after is null or s.not_after>statement_timestamp()))
 and exists (select 1 from public.profiles p join auth.users u on u.id=p.id
  where p.id=p_member and p.disabled_at is null and u.deleted_at is null and u.email_confirmed_at is not null
   and not coalesce(u.is_anonymous,false) and (u.banned_until is null or u.banned_until<=statement_timestamp())
   and p.country='AU' and p.age_attested and private.public_phone_verified(p.id)
   and not exists(select 1 from private.owner_customer_restrictions where user_id=p.id and restricted_at is not null)
   and p.accepted_version=nullif(current_setting('docked.reward_terms',true),'')
   and (select c.granted and c.version=nullif(current_setting('docked.reward_privacy',true),'')
        from private.consent_events c where c.user_id=p.id and c.purpose='privacy' order by c.created_at desc,c.id desc limit 1)
   and (select r.approved and not r.preview_community_only and r.minimum_age=18 and r.review_at>statement_timestamp()
        from private.region_policies r where r.country=p.country and r.state=p.state and r.effective_from<=statement_timestamp()
         and r.effective_to>statement_timestamp() order by r.effective_from desc,r.id desc limit 1))
 and not exists(select 1 from commercial_billing.recovery_cases where member_id=p_member and state='OPEN')
$$;

create function commercial_billing.daily_core_day(at_time timestamptz) returns date language sql immutable strict set search_path='' as $$
 select ((at_time at time zone 'Australia/Sydney')-interval '9 hours')::date
$$;

-- Internal only. Public-facing callers must prove the daily window or consume a
-- unique referral entitlement in this same transaction before invoking this.
create function commercial_billing.issue_core_reward(p_member uuid,p_sport text,p_count integer,p_origin text,p_key text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 ctl commercial_billing.control; source commercial_billing.definitions; core commercial_billing.definitions;
 reward commercial_billing.core_rewards; chosen uuid[]; evidence jsonb; product jsonb; cid uuid; slot_index integer:=0;
begin
 select * into strict ctl from commercial_billing.lock_control();
 insert into commercial_billing.accounts(member_id) values(p_member) on conflict do nothing;
 perform 1 from commercial_billing.accounts where member_id=p_member for update;
 if commercial_billing.reward_member(p_member) is not true then raise exception 'Reward eligibility required'; end if;
 select * into reward from commercial_billing.core_rewards where member_id=p_member and origin=p_origin and claim_key=p_key;
 if found then return reward.id; end if;
 if p_origin='daily' and p_key is distinct from commercial_billing.daily_core_day(clock_timestamp())::text
   then raise exception 'Daily window changed'; end if;
 if not ctl.issuance_enabled then raise exception 'Card issuance is paused'; end if;
 if p_origin='daily' and not ctl.daily_core_enabled then raise exception 'Daily packs are paused'; end if;
 perform commercial_billing.lock_roster_issuance();
 select array_agg(q.id order by q.id) into chosen from (
  select d.id from commercial_billing.definitions d where d.sport=p_sport and d.approved and d.rarity='RARE'
   and nullif(btrim(d.rights_reference),'') is not null and commercial_billing.roster_can_issue(d.sport,d.player_id)
   and (ctl.environment='acceptance' or d.snapshot->'synthetic'='false'::jsonb)
   order by random() limit p_count
 ) q;
 if coalesce(cardinality(chosen),0)<>p_count then raise exception 'Insufficient eligible Core players'; end if;
 insert into commercial_billing.core_rewards(member_id,origin,claim_key,sport,card_count)
 values(p_member,p_origin,p_key,p_sport,p_count) returning * into reward;
 select jsonb_agg(jsonb_build_object('rarity','CORE','sourceDefinition',id) order by id) into evidence from unnest(chosen) as d(id);
 product:=jsonb_build_object('id',p_origin||'-core-'||p_count,'configurationHash','free-core-v1','sport',p_sport,'type','CORE','name',case p_origin when 'daily' then 'Daily Core Pack' else 'Referral Core Pack' end,
  'cards',p_count,'priceCredits',0,'origin',p_origin);
 insert into commercial_billing.packs(id,core_reward_id,member_id,request,product,price,funding,draw_evidence,policy_version)
 values(reward.id,reward.id,p_member,reward.id,product,0,'[]',evidence,ctl.policy_version);
 for source in select * from commercial_billing.definitions where id=any(chosen) order by id for share loop
  if not source.approved then raise exception 'Core source approval changed'; end if;
  insert into commercial_billing.definitions(player_id,sport,rarity,lifetime_cap,approved,rights_reference,snapshot)
   values(source.player_id,source.sport,'CORE',null,true,source.rights_reference,source.snapshot)
   on conflict(sport,player_id,rarity) do nothing;
  select * into strict core from commercial_billing.definitions where sport=p_sport and player_id=source.player_id and rarity='CORE' for update;
  if not core.approved or core.rights_reference is distinct from source.rights_reference or core.snapshot is distinct from source.snapshot
   then raise exception 'Core edition differs from the approved source'; end if;
  insert into commercial_billing.cards(definition,serial,owner_id,pack,slot)
   values(core.id,core.issued+1,p_member,reward.id,slot_index) returning id into cid;
  insert into commercial_billing.ownership_events(card,to_member,reference) values(cid,p_member,'pack:'||reward.id);
  slot_index:=slot_index+1;
 end loop;
 insert into commercial_billing.audit(actor,action,reference,details)
 values(p_member::text,'core-reward-issued',reward.id::text,jsonb_build_object('origin',p_origin,'count',p_count,'sport',p_sport));
 return reward.id;
end $$;

create function commercial_billing.daily_core_status(p_member uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=commercial_billing.daily_core_day(statement_timestamp()); reward commercial_billing.core_rewards;
begin
 if commercial_billing.reward_member(p_member) is not true then raise exception 'Reward eligibility required'; end if;
 select * into reward from commercial_billing.core_rewards where member_id=p_member and origin='daily' and claim_key=today::text;
 return jsonb_build_object('window',today,'nextReset',((today+1)+time '09:00') at time zone 'Australia/Sydney',
  'member',p_member,'packId',reward.id,'sport',reward.sport,
  'enabled',(select daily_core_enabled and issuance_enabled from commercial_billing.control where id),
  'opened',exists(select 1 from commercial_billing.packs where id=reward.id and opened_at is not null));
end $$;
create function commercial_billing.claim_daily_core(p_member uuid,p_sport text,p_window date) returns uuid language plpgsql security definer set search_path='' as $$
begin
 -- Serialize claims across devices before checking the window. A queued call can
 -- cross 9am. It can never spend the next day's claim using yesterday's screen.
 perform pg_advisory_xact_lock(hashtextextended('daily-core:'||p_member::text,0));
 if p_window is distinct from commercial_billing.daily_core_day(clock_timestamp()) then raise exception 'Daily window changed'; end if;
 return commercial_billing.issue_core_reward(p_member,p_sport,3,'daily',p_window::text);
end $$;
revoke all on function commercial_billing.core_reward_pack_guard(),commercial_billing.core_reward_card_guard(),
 commercial_billing.reward_member(uuid),commercial_billing.issue_core_reward(uuid,text,integer,text,text),
 commercial_billing.daily_core_day(timestamptz),commercial_billing.daily_core_status(uuid),commercial_billing.claim_daily_core(uuid,text,date)
 from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;
grant execute on function commercial_billing.reward_member(uuid),commercial_billing.daily_core_status(uuid),commercial_billing.claim_daily_core(uuid,text,date) to docked_commercial_app;

-- Preserve existing Owner report definitions and distinguish the third pack origin.
create or replace function private.public_admin_records()
returns table(id text,category text,title text,detail text,fields jsonb)
language plpgsql stable security definer set search_path='' set statement_timeout='4s' as $$
begin
 perform private.public_owner_actor();
 return query
 select p.id::text,'members'::text,coalesce(nullif(s.display_name,''),'Customer'),
  case when coalesce(p.disabled_at,(select restricted_at from private.owner_customer_restrictions where user_id=p.id)) is null then 'Account enabled' else 'Account restricted' end,
  jsonb_build_object('Record ID',p.id,'Country',p.country,'State',p.state,'Created at',p.created_at,
   'Restricted at',coalesce(p.disabled_at,(select restricted_at from private.owner_customer_restrictions where user_id=p.id)),'Role',r.role,'Terms version',p.accepted_version,
   'Phone verified',private.public_phone_verified(p.id),
   'Commercial credits',coalesce((select sum(l.remaining) from commercial_billing.lots l where l.member_id=p.id),0),
   'Commercial cards',(select count(*) from commercial_billing.cards c where c.owner_id=p.id),
   'Open recovery holds',(select count(*) from commercial_billing.recovery_cases c where c.member_id=p.id and c.state='OPEN'))
 from public.profiles p left join private.social_profiles s on s.user_id=p.id left join private.roles r on r.user_id=p.id
 where not exists(select 1 from launch_transition.accounts a where a.user_id=p.id and a.kind in('customer','system'))
 union all
 select d.id::text,'cards',coalesce(d.snapshot->>'name','Player definition'),concat_ws(' · ',upper(d.sport),d.rarity,'Definition'),
  jsonb_build_object('Record ID',d.id,'Sport',d.sport,'Rarity',d.rarity,'Lifetime cap',d.lifetime_cap,
   'Lifetime issued',d.issued,'Historical issued',d.legacy_issued,'Approved',d.approved,'Record type','Definition')
 from commercial_billing.definitions d
 union all
 select c.id::text,'cards',coalesce(d.snapshot->>'name','Issued card'),concat_ws(' · ',upper(d.sport),d.rarity,'#'||c.serial),
  jsonb_build_object('Record ID',c.id,'Definition',c.definition,'Serial',c.serial,'Owner reference',c.owner_id,
   'Pack',c.pack,'Issued at',c.created_at,'Locked',c.locked,'Record type','Commercial issued card')
 from commercial_billing.cards c join commercial_billing.definitions d on d.id=c.definition
 union all
 select p.id::text,'packs',coalesce(p.product->>'name','Commercial pack'),case when p.core_reward_id is not null then 'Free Core reward · permanent allocation' when p.award_id is null then 'Paid credits · permanent allocation' else 'Free pack award · permanent allocation' end,
  jsonb_build_object('Record ID',p.id,'Member reference',p.member_id,'Request',p.request,'Price credits',p.price,
   'Card count',(select count(*) from commercial_billing.cards c where c.pack=p.id),'Product card count',p.product->'cards',
   'Created at',p.created_at,'Opened at',p.opened_at,'Policy version',p.policy_version,
   'Award reference',p.award_id,'Award reason',(select a.reason from commercial_billing.pack_awards a where a.id=p.award_id))
 from commercial_billing.packs p
 union all
 select r.key,'transactions','Google credit purchase',concat_ws(' · ',r.state,r.order_id),
  jsonb_build_object('Record ID',r.key,'Member reference',r.member_id,'Order reference',r.order_id,'State',r.state,
   'Environment',r.environment,'Gross AUD cents',r.gross_cents,'GST cents',r.tax_cents,
   'Refunded AUD cents',r.refunded_cents,'Credited',r.credited,'Created at',r.created_at,
   'Recovery hold',(select state from commercial_billing.recovery_cases c where c.receipt=r.key))
 from commercial_billing.receipts r;
end$$;

create or replace function private.owner_command_centre(p_start timestamptz,p_end timestamptz,p_sport text default null,p_include_staff boolean default false)
returns jsonb language plpgsql security definer set search_path='' set statement_timeout='5s' as $$
declare inventory jsonb;begin
 perform private.public_owner_actor();
 if p_start is null or p_end is null or p_end<=p_start or p_end-p_start>interval '366 days'
 or(p_sport is not null and p_sport not in('nfl','afl','nrl')) then raise exception 'Invalid report';end if;
 select coalesce(jsonb_agg(to_jsonb(d)),'[]') into inventory from(
  select id,coalesce(snapshot->>'name','Player definition') name,sport,rarity tier,''::text season,lifetime_cap max_supply,issued,
   lifetime_cap-issued available_lifetime_supply,(select count(*) from commercial_billing.cards c where c.definition=d.id) cards,
   (select count(distinct serial) from commercial_billing.cards c where c.definition=d.id) distinct_serials
  from commercial_billing.definitions d where p_sport is null or sport=p_sport order by sport,id)d;
 return jsonb_build_object('scope','live','generatedAt',clock_timestamp(),'inventory',inventory,'competitions','[]'::jsonb,'reports','[]'::jsonb,'emailFailures',null,
  'metrics',jsonb_build_object('customers',(select count(*) from public.profiles p where not exists(select 1 from launch_transition.accounts a where a.user_id=p.id and a.kind in('customer','system')) and(p_include_staff or not exists(select 1 from private.roles r where r.user_id=p.id))),
   'receiptsInReview',(select count(*) from commercial_billing.receipts where state='REVIEW'),
   'recoveryHolds',(select count(*) from commercial_billing.recovery_cases where state='OPEN'),
   'jobsNeedingAttention',(select count(*) from commercial_billing.jobs where state='attention'),
   'paidPacks',(select count(*) from commercial_billing.packs where created_at>=p_start and created_at<p_end and price>0),
   'awardedPacks',(select count(*) from commercial_billing.packs where created_at>=p_start and created_at<p_end and award_id is not null),
   'commercialCards',(select count(*) from commercial_billing.cards),
   'lifetimeIssued',(select sum(issued) from commercial_billing.definitions),
   'openSales',(select sales_enabled::int from commercial_billing.control where id),
   'openIssuance',(select issuance_enabled::int from commercial_billing.control where id)),
  'limitations',jsonb_build_array('Historical beta assets are excluded from commercial customer records. Lifetime counts include their permanent supply consumption.',
   'Marketplace and real scored competitions remain disabled. Use billing review for provider reconciliation and incident review for delivery evidence.'));
end$$;

create or replace function private.owner_commercial_summary(p_start timestamptz, p_end timestamptz)
returns jsonb language plpgsql stable security definer set search_path='' set statement_timeout='5s' as $$
declare result jsonb;
begin
  perform private.public_owner_actor();
  if p_start is null or p_end is null or p_start >= p_end or p_end-p_start > interval '367 days' then
    raise exception 'Invalid reporting period';
  end if;
  if not exists(select 1 from commercial_billing.control where id and environment='commercial') then
    raise exception 'Commercial reporting environment required';
  end if;
  with customers as (
    select p.id, p.created_at from public.profiles p
    where launch_transition.identity_allowed(p.id)
      and not exists (select 1 from private.roles r where r.user_id=p.id)
  ), cash as (
    select j.created_at, l.amount, r.tax_cents, r.gross_cents
    from commercial_billing.journals j
    join commercial_billing.lines l on l.journal=j.id and l.account='provider:google:receivable'
    join commercial_billing.receipts r on r.key=j.receipt and r.environment='commercial' and r.money_recorded
    where j.unit='AUD_CENTS' and j.created_at>=p_start and j.created_at<p_end
  ), days as (
    select d::date as business_day from generate_series((p_start at time zone 'Australia/Sydney')::date::timestamp,
      ((p_end - interval '1 microsecond') at time zone 'Australia/Sydney')::date::timestamp, interval '1 day') d
  ), growth as (
    select (created_at at time zone 'Australia/Sydney')::date as business_day,count(*) n from customers
    where created_at>=p_start and created_at<p_end group by 1
  ), sales as (
    select (created_at at time zone 'Australia/Sydney')::date as business_day,
      sum(greatest(amount,0)) gross, sum(greatest(-amount,0)) refunds from cash group by 1
  )
  select jsonb_build_object(
    'days',(select jsonb_agg(jsonb_build_object('day',d.business_day,'customers',coalesce(g.n,0),
      'sales',coalesce(s.gross,0),'refunds',coalesce(s.refunds,0)) order by d.business_day)
      from days d left join growth g using(business_day) left join sales s using(business_day)),
    'verified',(select count(*) from customers c where private.public_phone_verified(c.id)),
    'outstanding',(select coalesce(sum(l.remaining),0) from commercial_billing.lots l
      join commercial_billing.receipts r on r.key=l.receipt where r.environment='commercial' and r.money_recorded),
    'chargeTax',(select case when count(*)=count(tax_cents) then coalesce(sum(tax_cents),0) end from cash where amount>0),
    'pending',(select count(*) from commercial_billing.receipts where environment='commercial' and state='PENDING'),
    'packs',(select coalesce(jsonb_agg(to_jsonb(x) order by x.sport,x.type),'[]'::jsonb) from
      (select product->>'sport' sport,product->>'type' type,count(*) total from commercial_billing.packs
       where created_at>=p_start and created_at<p_end and price>0 group by 1,2) x),
    'awardedPacks',(select count(*) from commercial_billing.packs where created_at>=p_start and created_at<p_end and award_id is not null),
    'support',(select count(*) from private.owner_support_events where created_at>=p_start and created_at<p_end),
    'moderation',(select count(*) from private.social_reports where created_at>=p_start and created_at<p_end),
    'sms',(select jsonb_build_object('budget',budget_aud_cents,'reserved',reserved_aud_cents,'expires',expires_at)
      from sms_delivery.windows where enabled and allowlist is null and starts_at<=statement_timestamp()
      and expires_at>statement_timestamp() order by starts_at desc limit 1)
  ) into result;
  return result;
end$$;
