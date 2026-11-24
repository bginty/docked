-- Append-only Owner planning. No schedule is published and no award is issued here.
create table private.weekly_prize_plan_revisions (
  sport text not null check (sport in ('afl','nfl','nrl')),
  mode text not null check (mode in ('SALARY_CAP','OPEN')),
  week_start date not null check (extract(isodow from week_start)=1),
  revision integer not null check (revision>0),
  description text not null check (length(description) between 1 and 240),
  owner_id uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  primary key (sport,mode,week_start,revision)
);
alter table private.weekly_prize_plan_revisions enable row level security;
create trigger immutable before update or delete on private.weekly_prize_plan_revisions
  for each row execute function private.immutable();
revoke all on private.weekly_prize_plan_revisions from public, anon, authenticated, service_role, docked_app, docked_commercial_app, docked_beta_app;

create function private.owner_weekly_prize_plan(s text, m text, w date, expected integer, proposed text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := private.public_owner_actor();
  current_plan private.weekly_prize_plan_revisions%rowtype;
begin
  if s is null or s not in ('afl','nfl','nrl') or m is null or m not in ('SALARY_CAP','OPEN')
     or w is null or extract(isodow from w)<>1 then raise exception 'Invalid prize week or competition'; end if;
  if proposed is not null then
    if expected is null or expected<0 or length(btrim(proposed)) not between 1 and 240 then raise exception 'Invalid weekly prize'; end if;
    perform pg_advisory_xact_lock(hashtextextended('weekly-prize:'||s||':'||m||':'||(w-date '2000-01-01')::text,0));
  end if;
  select * into current_plan from private.weekly_prize_plan_revisions
    where sport=s and mode=m and week_start=w order by revision desc limit 1;
  if proposed is not null then
    if coalesce(current_plan.revision,0)<>expected then raise exception 'Prize changed' using errcode='40001'; end if;
    if current_plan.description is distinct from btrim(proposed) then
      insert into private.weekly_prize_plan_revisions(sport,mode,week_start,revision,description,owner_id)
      values (s,m,w,expected+1,btrim(proposed),actor) returning * into current_plan;
    end if;
  end if;
  return jsonb_build_object('revision',coalesce(current_plan.revision,0),'description',coalesce(current_plan.description,''));
end$$;
revoke all on function private.owner_weekly_prize_plan(text,text,date,integer,text) from public,anon,authenticated,service_role,docked_commercial_app,docked_beta_app;
grant execute on function private.owner_weekly_prize_plan(text,text,date,integer,text) to docked_app;

-- A private practice draft never appears on a public leaderboard.
create function public_gameplay.ranked_round_ids(s text)
returns uuid[] language plpgsql stable security definer set search_path='' as $$
begin
  if launch_transition.identity_allowed(public_gameplay.identity()) is not true
    or not exists (select 1 from public_gameplay.sports where sport=s and visible)
    then raise exception 'Rankings unavailable'; end if;
  return array(select r.competition_id from public_gameplay.rounds r
    where r.sport=s and r.enabled and r.fixture_kind='verified' and public_gameplay.round_allowed(r.competition_id));
end$$;
revoke all on function public_gameplay.ranked_round_ids(text) from public,anon,authenticated,service_role,docked_commercial_app,docked_beta_app;
grant execute on function public_gameplay.ranked_round_ids(text) to docked_app;
