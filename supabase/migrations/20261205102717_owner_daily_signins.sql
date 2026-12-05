-- Daily password sign-ins, across web and installed apps. No addresses or device identifiers.
set local lock_timeout = '2s';
create table private.owner_signin_daily (
  day date not null,
  member_key uuid not null,
  prior_signins integer not null default 0 check (prior_signins >= 0),
  new_signins integer not null default 0 check (new_signins >= 0),
  primary key (day, member_key)
);
create table private.owner_signin_coverage (
  day date primary key
);
create table private.owner_signin_start (
  singleton boolean primary key default true check (singleton),
  started_at timestamptz not null
);
revoke all on private.owner_signin_daily, private.owner_signin_coverage, private.owner_signin_start
  from public, anon, authenticated, service_role, docked_app, docked_beta_app;

create function private.capture_owner_signin() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  member uuid;
  local_day date := (new.created_at at time zone 'Australia/Sydney')::date;
begin
  select user_id into strict member from auth.sessions where id = new.session_id;
  insert into private.owner_signin_daily(day, member_key, new_signins)
    values (local_day, md5(to_char(local_day,'YYYY-MM-DD') || member::text)::uuid, 1)
    on conflict (day, member_key) do update
      set new_signins = private.owner_signin_daily.new_signins + 1;
  return new;
exception when others then
  -- A reporting issue must never reject the member's password sign-in.
  raise warning 'Docked daily sign-in reporting failed (%)', sqlstate;
  return new;
end $$;
revoke all on function private.capture_owner_signin()
  from public, anon, authenticated, service_role, docked_app, docked_beta_app;

-- Supabase creates one password AMR per successful password session. Refreshes
-- reuse that session, and subsequent MFA factors have other method names.
create trigger docked_daily_password_signin after insert on auth.mfa_amr_claims
  for each row when (new.authentication_method = 'password')
  execute function private.capture_owner_signin();
insert into private.owner_signin_start(started_at) values (clock_timestamp());

create function private.owner_daily_signins(first_day date, last_day date)
returns table (day date, users bigint, signins bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.public_owner_actor();
  if first_day is null or last_day is null or last_day < first_day or last_day - first_day > 365 then
    raise exception 'Invalid sign-in report period';
  end if;
  return query
    with days as (
      select first_day + n as d from generate_series(0,
        least(last_day, (now() at time zone 'Australia/Sydney')::date) - first_day) n
    ), totals as (
      select a.day, count(*) as members, sum(a.prior_signins + a.new_signins) as successes
      from private.owner_signin_daily a where a.day between first_day and last_day group by a.day
    )
    select d, case when c.day is not null or d > (s.started_at at time zone 'Australia/Sydney')::date
                   then coalesce(t.members, 0) end,
              case when c.day is not null or d > (s.started_at at time zone 'Australia/Sydney')::date
                   then coalesce(t.successes, 0) end
    from days cross join private.owner_signin_start s
    left join private.owner_signin_coverage c on c.day = d
    left join totals t on t.day = d order by d desc;
end $$;
revoke all on function private.owner_daily_signins(date,date)
  from public, anon, authenticated, service_role, docked_app, docked_beta_app;
grant execute on function private.owner_daily_signins(date,date) to docked_app;
