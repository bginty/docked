-- Each random ID identifies one foreground event, never a member or device.
create table private.native_app_opens (
  open_id uuid primary key,
  sydney_day date not null default ((now() at time zone 'Australia/Sydney')::date)
);
create index native_app_opens_day_idx on private.native_app_opens (sydney_day);
alter table private.native_app_opens enable row level security;
revoke all on private.native_app_opens from public, anon, authenticated, docked_app;
grant select, insert (open_id) on private.native_app_opens to docked_app;
create policy native_opens_runtime_insert on private.native_app_opens
  for insert to docked_app with check (true);
create policy native_opens_runtime_report on private.native_app_opens
  for select to docked_app using (true);
