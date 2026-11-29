-- Combine the current Core and referral pack origins with provider-specific receipt and refund reporting.
-- Preserve existing restricted Owner functions and ACLs. Refund reversals offset refunds on their booking date.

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
 select p.id::text,'packs',coalesce(p.product->>'name','Commercial pack'),case when p.core_reward_id is not null then 'Free Core reward · permanent allocation' when p.referral_spin_id is not null then 'Free Standard referral reward · permanent allocation' when p.price>0 then 'Paid credits · permanent allocation' else 'Free pack award · permanent allocation' end,
  jsonb_build_object('Record ID',p.id,'Member reference',p.member_id,'Request',p.request,'Price credits',p.price,
   'Card count',(select count(*) from commercial_billing.cards c where c.pack=p.id),'Product card count',p.product->'cards',
   'Created at',p.created_at,'Opened at',p.opened_at,'Policy version',p.policy_version,
   'Referral spin',p.referral_spin_id,'Award reference',p.award_id,'Award reason',(select a.reason from commercial_billing.pack_awards a where a.id=p.award_id))
 from commercial_billing.packs p
 union all
 select r.key,'transactions',case r.provider when 'apple' then 'Apple credit purchase' else 'Google credit purchase' end,concat_ws(' · ',r.state,r.order_id),
  jsonb_build_object('Record ID',r.key,'Member reference',r.member_id,'Order reference',r.order_id,'State',r.state,
   'Store',r.provider,'Product ID',r.product->>'id','Environment',r.environment,'Gross AUD cents',r.gross_cents,'GST cents',r.tax_cents,
   'Refunded AUD cents',coalesce(r.apple_net_refund_cents,r.refunded_cents),'Historical refunded AUD cents',r.refunded_cents,'Credited',r.credited,'Created at',r.created_at,
   'Recovery hold',(select state from commercial_billing.recovery_cases c where c.receipt=r.key))
 from commercial_billing.receipts r;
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
    select j.created_at, l.amount, r.tax_cents, j.id=r.key||':charge' as is_charge
    from commercial_billing.journals j
    join commercial_billing.lines l on l.journal=j.id
    join commercial_billing.receipts r on r.key=j.receipt and r.environment='commercial' and r.money_recorded
      and l.account='provider:'||r.provider||':receivable'
    where j.unit='AUD_CENTS' and j.created_at>=p_start and j.created_at<p_end
  ), days as (
    select d::date as business_day from generate_series((p_start at time zone 'Australia/Sydney')::date::timestamp,
      ((p_end - interval '1 microsecond') at time zone 'Australia/Sydney')::date::timestamp, interval '1 day') d
  ), growth as (
    select (created_at at time zone 'Australia/Sydney')::date as business_day,count(*) n from customers
    where created_at>=p_start and created_at<p_end group by 1
  ), sales as (
    select (created_at at time zone 'Australia/Sydney')::date as business_day,
      sum(amount) filter (where is_charge) gross, -sum(amount) filter (where not is_charge) refunds from cash group by 1
  )
  select jsonb_build_object(
    'days',(select jsonb_agg(jsonb_build_object('day',d.business_day,'customers',coalesce(g.n,0),
      'sales',coalesce(s.gross,0),'refunds',coalesce(s.refunds,0)) order by d.business_day)
      from days d left join growth g using(business_day) left join sales s using(business_day)),
    'verified',(select count(*) from customers c where private.public_phone_verified(c.id)),
    'outstanding',(select coalesce(sum(l.remaining),0) from commercial_billing.lots l
      join commercial_billing.receipts r on r.key=l.receipt where r.environment='commercial' and r.money_recorded),
    'chargeTax',(select case when count(*)=count(tax_cents) then coalesce(sum(tax_cents),0) end from cash where is_charge),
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
