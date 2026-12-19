-- Private proposal, never applied to the hosted database.
-- Intended only with the existing owner-only reporting API and capture trigger.
begin;
set local lock_timeout = '2s';
do $review$
declare t text;
begin
 foreach t in array ARRAY['owner_signin_start','owner_signin_daily','owner_signin_coverage'] loop
  if not exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname=t and c.relkind='r' and not c.relrowsecurity and not c.relforcerowsecurity and pg_get_userbyid(c.relowner)='postgres') then
    raise exception 'Unexpected owner or RLS state for %',t;
  end if;
  if exists(select 1 from pg_policies where schemaname='private' and tablename=t) then raise exception 'Review policies for %',t; end if;
 end loop;
end $review$;
alter table private.owner_signin_start enable row level security;
alter table private.owner_signin_coverage enable row level security;
alter table private.owner_signin_daily enable row level security;
commit;
