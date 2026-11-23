-- Keep closed historical receipts. Any open free offer must be cancelled before switching terms.
alter table commercial_billing.card_swaps
  alter column fee set default 50,
  drop constraint card_swaps_fee_check,
  add constraint card_swaps_fee_check check (fee = 50 or (fee = 0 and state <> 'OPEN'));
alter table commercial_billing.journals drop constraint no_new_swap_charge;

create function commercial_billing.market_purchaser(member uuid)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists (
    select 1 from commercial_billing.receipts r
    join commercial_billing.control c on c.id and c.environment=r.environment
    where r.member_id=member and r.credited and r.money_recorded
      and r.state='PURCHASED' and r.gross_cents>0 and r.refunded_cents=0
      and not exists(select 1 from commercial_billing.recovery_cases h where h.member_id=member and h.state='OPEN')
  )
$$;
revoke all on function commercial_billing.market_purchaser(uuid) from public, anon, authenticated, service_role;
grant execute on function commercial_billing.market_purchaser(uuid) to docked_commercial_app;

create function commercial_billing.guard_purchaser_transfer()
returns trigger language plpgsql security definer set search_path='' as $$
declare first_member uuid; second_member uuid; ref text; terms text; privacy text;
begin
  if tg_table_name='listings' then
    if new.state not in ('OPEN','SOLD') then return new; end if;
    first_member:=new.seller;
    if new.state='SOLD' then second_member:=new.buyer; end if;
  else
    if new.state not in ('OPEN','COMPLETED') then return new; end if;
    first_member:=new.maker; second_member:=new.taker;
    if new.fee<>50 then raise exception 'Current swap fee is 50 credits'; end if;
    if new.state='COMPLETED' then
      ref:='swap:'||new.id;
      if not exists(select 1 from commercial_billing.journals j where j.id=ref and j.actor=new.maker::text and j.unit='CREDITS' and j.transaction_id=txid_current())
        or (select count(*) from commercial_billing.lines where journal=ref)<>2
        or not exists(select 1 from commercial_billing.lines where journal=ref and account='member:'||new.maker and amount=-50)
        or not exists(select 1 from commercial_billing.lines where journal=ref and account='system:swap-fees' and amount=50)
      then raise exception 'Confirmed 50-credit proposer fee required'; end if;
    end if;
  end if;
  if not commercial_billing.market_purchaser(first_member)
    or (second_member is not null and not commercial_billing.market_purchaser(second_member))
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
revoke all on function commercial_billing.guard_purchaser_transfer() from public, anon, authenticated, service_role;
create trigger zz_market_purchasers before insert or update on commercial_billing.listings
  for each row execute function commercial_billing.guard_purchaser_transfer();
create trigger zz_swap_purchasers before insert or update on commercial_billing.card_swaps
  for each row execute function commercial_billing.guard_purchaser_transfer();
