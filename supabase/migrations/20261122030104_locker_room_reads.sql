create table private.lounge_reads (
 profile_id uuid not null references private.lounge_members,channel text not null check(channel in ('main','nfl','afl','nrl')),
 seen_at timestamptz not null,seen_id uuid not null,primary key(profile_id,channel)
);
alter table private.lounge_reads enable row level security;
create policy own_lounge_reads on private.lounge_reads to docked_app using(profile_id=private.lounge_actor(false)) with check(profile_id=private.lounge_actor(false));
grant select,insert,update on private.lounge_reads to docked_app;
