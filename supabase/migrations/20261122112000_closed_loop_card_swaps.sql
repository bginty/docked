-- Independent commercial controls. Existing rows, supply and holdings stay intact.
create table commercial_billing.market_modes (
 singleton boolean primary key default true check(singleton),
 listings boolean not null default false, purchases boolean not null default false, swaps boolean not null default false
);
insert into commercial_billing.market_modes default values;
create table commercial_billing.card_swaps (
 id uuid primary key default gen_random_uuid(), parent uuid unique references commercial_billing.card_swaps,
 maker uuid not null references commercial_billing.accounts, taker uuid not null references commercial_billing.accounts,
 offered uuid not null references commercial_billing.cards, requested uuid not null references commercial_billing.cards,
 fee integer not null default 50 check(fee=50), created_at timestamptz not null default clock_timestamp(),
 expires timestamptz not null default (clock_timestamp()+interval '48 hours'),
 state text not null default 'OPEN' check(state in('OPEN','COMPLETED','CANCELLED','DECLINED','EXPIRED','COUNTERED','UNAVAILABLE')),
 check(maker<>taker and offered<>requested)
);
create unique index commercial_open_swap_reservation on commercial_billing.card_swaps(offered) where state='OPEN';
create index commercial_swap_maker on commercial_billing.card_swaps(maker,created_at desc);
create index commercial_swap_taker on commercial_billing.card_swaps(taker,created_at desc);
create index commercial_swap_requested on commercial_billing.card_swaps(requested) where state='OPEN';
create index commercial_swap_expiry on commercial_billing.card_swaps(expires) where state='OPEN';
alter table commercial_billing.card_swaps enable row level security;
alter table commercial_billing.market_modes enable row level security;
revoke all on commercial_billing.card_swaps,commercial_billing.market_modes from public,anon,authenticated,service_role;
grant select on commercial_billing.market_modes to docked_commercial_app;
grant select,insert on commercial_billing.card_swaps to docked_commercial_app;
grant update(state) on commercial_billing.card_swaps to docked_commercial_app;
create policy runtime_modes on commercial_billing.market_modes for select to docked_commercial_app using(true);
create policy runtime_swaps on commercial_billing.card_swaps to docked_commercial_app using(true) with check(true);

create function commercial_billing.market_reservations() returns trigger language plpgsql
security definer set search_path='' as $$
declare modes commercial_billing.market_modes;
begin
 perform pg_advisory_xact_lock(71820342);
 select * into strict modes from commercial_billing.market_modes where singleton for share;
 if tg_table_name='listings' then
   if new.state='OPEN' and not modes.listings then raise exception 'Listings paused'; end if;
   if new.state='SOLD' and not modes.purchases then raise exception 'Purchases paused'; end if;
   if tg_op='INSERT' then
     update commercial_billing.card_swaps set state='EXPIRED' where offered=new.card and state='OPEN' and expires<=clock_timestamp();
     if exists(select 1 from commercial_billing.card_swaps where offered=new.card and state='OPEN') then raise exception 'Card reserved for an offer'; end if;
   elsif old.state='OPEN' and new.state<>'OPEN' then
     update commercial_billing.card_swaps set state='UNAVAILABLE' where requested=new.card and state='OPEN';
   end if;
 elsif tg_table_name='card_swaps' then
   if new.state in ('OPEN','COMPLETED') and not modes.swaps then raise exception 'Swaps paused'; end if;
   if tg_op='INSERT' then
     if new.state<>'OPEN' or exists(select 1 from commercial_billing.listings where card=new.offered and state='OPEN') then raise exception 'Offered card unavailable'; end if;
   elsif old.state<>'OPEN' or new.state='OPEN' or (to_jsonb(new)-'state')<>(to_jsonb(old)-'state') then raise exception 'Immutable swap terms'; end if;
 end if;
 return new;
end $$;
revoke all on function commercial_billing.market_reservations() from public,anon,authenticated,service_role;
create trigger market_sale_reservation before insert or update on commercial_billing.listings for each row execute function commercial_billing.market_reservations();
create trigger market_offer_reservation before insert or update on commercial_billing.card_swaps for each row execute function commercial_billing.market_reservations();

-- The activity stream is a transactional outbox. A failed delivery never retries settlement.
create table commercial_billing.market_outbox (
 reference text not null, recipient uuid not null, kind text not null check(kind in ('sale','offer','swap')),
 created_at timestamptz not null default clock_timestamp(), primary key(reference,recipient)
);
create index commercial_market_recipient_activity on commercial_billing.market_outbox(recipient,created_at desc,reference desc);
alter table commercial_billing.market_outbox enable row level security;
revoke all on commercial_billing.market_outbox from public,anon,authenticated,service_role,docked_commercial_app;
grant select on commercial_billing.market_outbox to docked_commercial_app;
create policy member_market_activity on commercial_billing.market_outbox for select to docked_commercial_app using(recipient=auth.uid());
create function commercial_billing.queue_market_activity() returns trigger language plpgsql security definer set search_path='' as $$
declare ref text; a uuid; b uuid; k text;
begin
 if tg_table_name='listings' then
   if new.state<>'SOLD' then return new; end if;
   ref:='sale:'||new.id; a:=new.seller; b:=new.buyer; k:='sale';
 else
   ref:='swap:'||new.id||':'||new.state; a:=new.maker; b:=new.taker;
   k:=case when new.state='COMPLETED' then 'swap' else 'offer' end;
 end if;
 insert into commercial_billing.market_outbox(reference,recipient,kind) values(ref,a,k),(ref,b,k) on conflict do nothing;
 return new;
end $$;
revoke all on function commercial_billing.queue_market_activity() from public,anon,authenticated,service_role,docked_commercial_app;
create trigger commercial_sale_outbox after update on commercial_billing.listings for each row execute function commercial_billing.queue_market_activity();
create trigger commercial_swap_outbox after insert or update on commercial_billing.card_swaps for each row execute function commercial_billing.queue_market_activity();
