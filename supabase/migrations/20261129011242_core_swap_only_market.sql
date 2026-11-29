-- Zero denotes an owner-published swap-only listing. Positive prices retain
-- their original meaning and historical rows keep their original terms.
alter table commercial_billing.listings drop constraint listings_price_check,
  add constraint listings_price_check check (price between 0 and 1000000000 and (price > 0 or state <> 'SOLD'));

create function commercial_billing.core_market_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  core boolean;
begin
  if tg_table_name='listings' then
    if new.state='CANCELLED' then return new; end if;
    select d.rarity='CORE' into strict core from commercial_billing.cards c
      join commercial_billing.definitions d on d.id=c.definition where c.id=new.card;
    if core and (new.price<>0 or new.state='SOLD') then raise exception 'Core cards are swap only'; end if;
    if not core then
      if new.price=0 then raise exception 'A sale requires a positive price'; end if;
      return new;
    end if;
    if tg_op='UPDATE' then raise exception 'Remove the old Core listing before listing for swaps'; end if;
  else
    if new.state not in ('OPEN','COMPLETED') or not exists (
      select 1 from commercial_billing.cards c join commercial_billing.definitions d on d.id=c.definition
      where c.id in (new.offered,new.requested) and d.rarity='CORE'
    ) then return new; end if;
  end if;
  perform pg_advisory_xact_lock(71820342);
  if not exists(select 1 from commercial_billing.market_period('swaps') where revision>0 and is_open)
    or not exists(select 1 from commercial_billing.market_modes where singleton and swaps)
    then raise exception 'Core swaps require an open trade period'; end if;
  return new;
end $$;
revoke all on function commercial_billing.core_market_guard() from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;
create trigger core_market_listing before insert or update on commercial_billing.listings
  for each row execute function commercial_billing.core_market_guard();
create trigger core_market_swap before insert or update on commercial_billing.card_swaps
  for each row execute function commercial_billing.core_market_guard();
