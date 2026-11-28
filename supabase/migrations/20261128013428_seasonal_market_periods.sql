-- No period is scheduled by this migration. Existing operational switches remain authoritative.
create table private.market_period_revisions (
  kind text not null check (kind in ('swaps')),
  revision integer not null check (revision > 0),
  enabled boolean not null,
  first_day date,
  last_day date,
  owner_id uuid,
  check (owner_id is not null or revision=1), -- first deployment can be scheduled by the release operator
  created_at timestamptz not null default clock_timestamp(),
  primary key (kind,revision),
  check (not enabled or (first_day is not null and last_day is not null)),
  check (first_day is null or last_day is null or first_day <= last_day)
);
alter table private.market_period_revisions enable row level security;
revoke all on private.market_period_revisions from public,anon,authenticated,service_role,docked_app,docked_commercial_app,docked_beta_app;
create trigger market_period_history before update or delete on private.market_period_revisions
  for each row execute function private.immutable();

create function commercial_billing.market_period(period_kind text)
returns table(revision integer, enabled boolean, first_day date, last_day date, is_open boolean)
language sql volatile security definer set search_path='' as $$
  select coalesce(r.revision,0), coalesce(r.enabled,false), r.first_day, r.last_day,
    case when r.revision is null then true
      else r.enabled and (clock_timestamp() at time zone 'Australia/Sydney')::date between r.first_day and r.last_day end
  from (select 1) seed left join lateral (
    select p.* from private.market_period_revisions p where p.kind=period_kind order by p.revision desc limit 1
  ) r on true where period_kind in ('swaps')
$$;
revoke all on function commercial_billing.market_period(text) from public,anon,authenticated,service_role,docked_app,docked_beta_app;
grant execute on function commercial_billing.market_period(text) to docked_commercial_app;

create function private.owner_market_period(period_kind text, expected integer, enable_period boolean, start_day date, end_day date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid := private.public_owner_actor(); current_period record;
begin
  if actor is null or period_kind is null or period_kind not in ('swaps') then raise exception 'Owner and valid period required'; end if;
  if enable_period is not null then perform pg_advisory_xact_lock(71820342); end if;
  select * into strict current_period from commercial_billing.market_period(period_kind);
  if enable_period is not null then
    if expected is distinct from current_period.revision then raise exception 'Period changed; reload' using errcode='40001'; end if;
    if enable_period and (start_day is null or end_day is null or not isfinite(start_day) or not isfinite(end_day) or end_day<start_day
      or end_day<(clock_timestamp() at time zone 'Australia/Sydney')::date) then raise exception 'Invalid trade dates'; end if;
    if exists(select 1 from commercial_billing.control where id and environment='commercial'
      and approvals->>'marketplaceTerms' is distinct from '2026-11-28-seasonal-market-v4')
    then raise exception 'Seasonal marketplace terms required'; end if;
    -- Editing or closing a period retires outstanding offers at their original terms.
    update commercial_billing.card_swaps set state='EXPIRED' where state='OPEN';
    insert into private.market_period_revisions(kind,revision,enabled,first_day,last_day,owner_id)
    values(period_kind,expected+1,enable_period,case when enable_period then start_day else current_period.first_day end,
      case when enable_period then end_day else current_period.last_day end,actor);
    select * into strict current_period from commercial_billing.market_period(period_kind);
  end if;
  return to_jsonb(current_period);
end $$;
revoke all on function private.owner_market_period(text,integer,boolean,date,date) from public,anon,authenticated,service_role,docked_commercial_app,docked_beta_app;
grant execute on function private.owner_market_period(text,integer,boolean,date,date) to docked_app;

alter table commercial_billing.listings add column fee_policy text not null default 'credit-sale-5pct-cap2000-v2'
  check (fee_policy in ('credit-sale-5pct-cap2000-v2','credit-sale-5pct-v3'));
grant update(fee_policy) on commercial_billing.listings to docked_commercial_app;
alter table commercial_billing.card_swaps drop constraint card_swaps_fee_check,
  add constraint card_swaps_fee_check check (fee in (0,50));

create function commercial_billing.market_member_can_trade(member uuid)
returns boolean language sql volatile security definer set search_path='' as $$
 select member is not null and
   not exists(select 1 from commercial_billing.recovery_cases h where h.member_id=member and h.state='OPEN')
   and (commercial_billing.market_purchaser(member) or exists(
     select 1 from commercial_billing.market_period('swaps') p
      where p.revision>0 and p.is_open
   ))
$$;
revoke all on function commercial_billing.market_member_can_trade(uuid) from public,anon,authenticated,service_role,docked_app,docked_beta_app;
grant execute on function commercial_billing.market_member_can_trade(uuid) to docked_commercial_app;

create or replace function commercial_billing.market_listing_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.state='OPEN' and new.fee_policy<>'credit-sale-5pct-v3'
   and exists(select 1 from commercial_billing.control where id and approvals->>'marketplaceTerms'='2026-11-28-seasonal-market-v4')
 then raise exception 'Review current selling fee before listing'; end if;
 if tg_op='INSERT' then
  if new.state<>'OPEN' or new.revision<>1 or new.buyer is not null or new.fee is not null
   or new.net is not null or new.sold_at is not null or new.funding is not null
  then raise exception 'New commercial listing must be open and unsettled';end if;
  if not exists(select 1 from commercial_billing.cards c join commercial_billing.packs p on p.id=c.pack
   join commercial_billing.definitions d on d.id=c.definition
   where c.id=new.card and c.owner_id=new.seller and not c.locked and p.opened_at is not null
    and d.sport in('nfl','afl','nrl')) then raise exception 'Owned opened commercial card required';end if;
 else
  if old.state<>'OPEN' then raise exception 'Closed commercial listing history immutable';end if;
  if (to_jsonb(new)-array['state','price','revision','fee_policy','buyer','fee','net','sold_at','funding'])
   is distinct from (to_jsonb(old)-array['state','price','revision','fee_policy','buyer','fee','net','sold_at','funding'])
  then raise exception 'Commercial listing identity immutable';end if;
  if new.state='OPEN' then
   if new.revision<>old.revision+1 or
    (to_jsonb(new)-array['price','revision','fee_policy']) is distinct from (to_jsonb(old)-array['price','revision','fee_policy'])
   then raise exception 'Exact next listing revision required';end if;
  else
   if new.price<>old.price or new.revision<>old.revision or new.fee_policy<>old.fee_policy then raise exception 'Closing listing terms immutable';end if;
   if new.state='CANCELLED' and (to_jsonb(new)-'state') is distinct from (to_jsonb(old)-'state')
   then raise exception 'Cancellation cannot change settlement values';end if;
   if new.state='SOLD' then
    if new.buyer is null or new.buyer=new.seller or new.fee is distinct from (case when new.fee_policy='credit-sale-5pct-v3' then round(new.price::numeric*0.05) else least(2000,round(new.price::numeric*0.05)) end)
     or new.net is distinct from new.price-new.fee or new.sold_at is null or jsonb_typeof(new.funding) is distinct from 'array'
     or not exists(select 1 from commercial_billing.cards where id=new.card and owner_id=new.buyer)
     or not exists(select 1 from commercial_billing.ownership_events where card=new.card and from_member=new.seller and to_member=new.buyer and reference='sale:'||new.id)
     or not exists(select 1 from commercial_billing.journals where id='sale:'||new.id and unit='CREDITS')
    then raise exception 'Exact commercial settlement evidence required';end if;
   end if;
  end if;
 end if;
 return new;
end $$;
create or replace function commercial_billing.guard_purchaser_transfer()
returns trigger language plpgsql security definer set search_path='' as $$
declare first_member uuid; second_member uuid; ref text; terms text; privacy text; period record;
begin
  if tg_table_name='listings' then
    if new.state not in ('OPEN','SOLD') then return new; end if;
    first_member:=new.seller;
    if new.state='SOLD' then second_member:=new.buyer; end if;
  else
    if new.state not in ('OPEN','COMPLETED') then return new; end if;
    first_member:=new.maker; second_member:=new.taker;
    perform pg_advisory_xact_lock(71820342);
    select * into strict period from commercial_billing.market_period('swaps');
    if not period.is_open or new.fee is distinct from (case when period.revision>0 then 0 else 50 end)
    then raise exception 'Trading period or swap fee changed'; end if;
    if tg_op='INSERT' and period.revision>0 then
      new.expires:=least(new.expires,(period.last_day+1)::timestamp at time zone 'Australia/Sydney');
    end if;
    if new.state='COMPLETED' and new.expires<=clock_timestamp() then raise exception 'Swap expired'; end if;
    if new.state='COMPLETED' and new.fee=0 and exists(select 1 from commercial_billing.journals where id='swap:'||new.id)
    then raise exception 'Free exchanges must have no fee journal'; end if;
    if new.state='COMPLETED' and new.fee=50 then
      ref:='swap:'||new.id;
      if not exists(select 1 from commercial_billing.journals j where j.id=ref and j.actor=new.maker::text and j.unit='CREDITS' and j.transaction_id=txid_current())
        or (select count(*) from commercial_billing.lines where journal=ref)<>2
        or not exists(select 1 from commercial_billing.lines where journal=ref and account='member:'||new.maker and amount=-50)
        or not exists(select 1 from commercial_billing.lines where journal=ref and account='system:swap-fees' and amount=50)
      then raise exception 'Confirmed 50-credit proposer fee required'; end if;
    end if;
  end if;
  if not commercial_billing.market_member_can_trade(first_member)
    or (second_member is not null and not commercial_billing.market_member_can_trade(second_member))
  then raise exception 'Verified in-app credit purchase required for each trading member'; end if;
  if exists(select 1 from commercial_billing.control where id and environment='commercial') then
    select g.terms_version,g.privacy_version into terms,privacy from public_gameplay.policy g
      join commercial_billing.control c on c.id and c.approvals->>'marketplaceTerms'=g.terms_version
      where g.id and g.enabled and g.valid_until>clock_timestamp();
    if terms is null or not commercial_billing.market_party_allowed(auth.uid(),first_member,terms,privacy)
      or (second_member is not null and not commercial_billing.market_party_allowed(auth.uid(),second_member,terms,privacy))
    then raise exception 'Current Marketplace consent and eligibility required'; end if;
  end if;
  return new;
end $$;
