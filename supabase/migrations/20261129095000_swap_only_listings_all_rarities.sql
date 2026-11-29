-- A zero price is a public invitation to swap. The owner must remove the
-- listing before switching between a credit sale and a swap invitation.
create or replace function commercial_billing.core_market_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  core boolean;
begin
  if tg_table_name='listings' then
    if new.state='CANCELLED' then return new; end if;
    select d.rarity='CORE' into strict core from commercial_billing.cards c
      join commercial_billing.definitions d on d.id=c.definition where c.id=new.card;
    if core and (new.price<>0 or new.state='SOLD') then raise exception 'Core cards are swap only'; end if;
    if tg_op='UPDATE' and (old.price=0 or new.price=0) then
      raise exception 'Remove the swap listing before changing its terms';
    end if;
    if new.price>0 then return new; end if;
  else
    if new.state not in ('OPEN','COMPLETED') or not exists (
      select 1 from commercial_billing.cards c join commercial_billing.definitions d on d.id=c.definition
      where c.id in (new.offered,new.requested) and d.rarity='CORE'
    ) then return new; end if;
  end if;
  perform pg_advisory_xact_lock(71820342);
  if not exists(select 1 from commercial_billing.market_period('swaps') where revision>0 and is_open)
    or not exists(select 1 from commercial_billing.market_modes where singleton and swaps)
    then raise exception 'Swap-only listings and Core swaps require an open trade period'; end if;
  return new;
end $$;
