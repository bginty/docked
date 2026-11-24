-- Private App Store reconciliation queue. Only hashed receipt references are kept.
create table commercial_billing.apple_notification_jobs (
  id text primary key,
  receipt text check (receipt ~ '^[0-9a-f]{64}$'),
  kind text not null check (kind ~ '^[A-Z_]{1,64}$'),
  signed_at timestamptz,
  state text not null default 'pending' check (state in ('pending','working','done','attention')),
  attempts integer not null default 0 check (attempts between 0 and 12),
  next_attempt_at timestamptz not null default now(),
  lease uuid, lease_until timestamptz, completed_at timestamptz,
  created_at timestamptz not null default now(),
  check ((kind = 'TEST') = (receipt is null)),
  check ((kind = 'SCHEDULED') = (signed_at is null)),
  check ((state = 'working') = (lease is not null)),
  check ((state = 'working') = (lease_until is not null))
);
create index apple_notification_jobs_due on commercial_billing.apple_notification_jobs(next_attempt_at,lease_until)
  where state in ('pending','working');
create index apple_completed_refund_notices on commercial_billing.apple_notification_jobs(receipt,kind,signed_at)
  where state='done' and kind in ('REFUND','REVOKE','REFUND_REVERSED');
create index apple_receipts_due on commercial_billing.receipts(environment,next_reconcile_at,key)
  where provider='apple' and state in ('PENDING','PURCHASED','REVOKED','REVIEW');
alter table commercial_billing.apple_notification_jobs enable row level security;
revoke all on commercial_billing.apple_notification_jobs from public,anon,authenticated,service_role;
grant select,insert on commercial_billing.apple_notification_jobs to docked_commercial_app;
grant update(state,attempts,next_attempt_at,lease,lease_until,completed_at) on commercial_billing.apple_notification_jobs to docked_commercial_app;
create policy apple_notification_jobs_runtime on commercial_billing.apple_notification_jobs
  for all to docked_commercial_app using (true) with check (true);
