-- Score-only Gridiron rounds. No round opens until its reviewed calendar row is published.
create table public_gameplay.gridiron_weeks (
  season integer not null check (season >= 2026),
  week integer not null check (week between 1 and 18 and (season > 2026 or week >= 13)),
  opens_at timestamptz not null,
  locks_at timestamptz not null check (locks_at > opens_at),
  published boolean not null default false,
  finalised boolean not null default false,
  primary key (season, week)
);
create table public_gameplay.gridiron_entries (
  season integer not null, week integer not null, member uuid not null,
  mode text not null check (mode in ('OPEN','SALARY_CAP')),
  entry_key uuid not null unique default gen_random_uuid(),
  slots jsonb not null check (jsonb_typeof(slots)='array' and jsonb_array_length(slots)<=7),
  saved_at timestamptz not null,
  primary key (season, week, mode, member),
  foreign key (season,week) references public_gameplay.gridiron_weeks
);
create table public_gameplay.gridiron_points (
  season integer not null, week integer not null, player uuid not null,
  base_cents integer, source_ref text not null check (length(source_ref)>0),
  observed_at timestamptz not null,
  primary key (season, week, player),
  foreign key (season,week) references public_gameplay.gridiron_weeks
);
alter table public_gameplay.gridiron_weeks enable row level security;
alter table public_gameplay.gridiron_entries enable row level security;
alter table public_gameplay.gridiron_points enable row level security;
revoke all on public_gameplay.gridiron_weeks, public_gameplay.gridiron_entries, public_gameplay.gridiron_points
  from public, anon, authenticated, service_role, docked_app, docked_commercial_app, docked_beta_app;

-- A secure save reuses personal_team's ownership, dual-format, salary, slot and revision checks.
-- Only the requested week's snapshot is written. Later private draft saves cannot rewrite it.
create function public_gameplay.gridiron_team(yr integer, wk integer, fmt text, expected integer, picks jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid := public_gameplay.identity(); r public_gameplay.gridiron_weeks; draft jsonb; frozen jsonb; checked_at timestamptz;
begin
  select * into strict r from public_gameplay.gridiron_weeks where season=yr and week=wk and published for share;
  if clock_timestamp()<r.opens_at or clock_timestamp()>=r.locks_at then raise exception 'Round locked'; end if;
  draft:=public_gameplay.personal_team('nfl',fmt,expected,picks);
  if picks is null then
    select slots into frozen from public_gameplay.gridiron_entries where season=yr and week=wk and member=u and mode=fmt;
    if found then
      draft:=jsonb_set(draft,'{selections}',(select coalesce(jsonb_agg(jsonb_build_object('slot',p->>'slot','card',p->>'card') order by ord),'[]'::jsonb)
        from jsonb_array_elements(frozen) with ordinality s(p,ord)
        where exists (select 1 from jsonb_array_elements(draft->'cards') c where c->>'id'=p->>'card')));
    end if;
    return draft;
  end if;
  if yr>=2026 and not (yr=2026 and wk=13) and jsonb_array_length(picks) not in (0,7)
    then raise exception 'Seven positions required'; end if;
  if exists(select from public_gameplay.gridiron_entries e
    cross join lateral jsonb_array_elements(e.slots) other
    join lateral jsonb_array_elements(picks) pick on pick->>'card'=other->>'card'
    where e.season=yr and e.week=wk and e.member=u and e.mode<>fmt)
    then raise exception 'Copy used in other lineup'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('card',p->>'card','slot',p->>'slot','player',c->>'player_id',
    'name',c->>'name','position',c->>'position','team',d.snapshot->>'team','tier',c->>'tier',
    'tenths',(rules.document->'rarities'->(c->>'tier')->>'multiplierTenths')::integer) order by ord),'[]'::jsonb)
    into frozen from jsonb_array_elements(draft->'selections') with ordinality s(p,ord)
    join lateral jsonb_array_elements(draft->'cards') c on c->>'id'=p->>'card'
    join commercial_billing.cards b on b.id=(c->>'id')::uuid join commercial_billing.definitions d on d.id=b.definition
    join credits_sandbox.rarity_configuration rules on rules.version='docked-lifetime-rarity-v1';
  if jsonb_array_length(frozen)<>jsonb_array_length(picks) or exists
    (select 1 from jsonb_array_elements(frozen) f where (f->>'tenths')::int between 10 and 15 is not true)
    then raise exception 'Round card configuration unavailable'; end if;
  checked_at:=clock_timestamp();
  if checked_at>=r.locks_at then raise exception 'Round locked'; end if;
  insert into public_gameplay.gridiron_entries(season,week,member,mode,slots,saved_at) values(yr,wk,u,fmt,frozen,checked_at)
    on conflict(season,week,mode,member) do update set slots=excluded.slots,saved_at=excluded.saved_at;
  return draft;
end $$;

-- Validate the physical card's owner at kickoff against the existing ledger.
-- The one-time 2026 Week 13 capture uses the owner's approved capture time instead.
create view public_gameplay.gridiron_slots with (security_invoker=true) as
  select e.season,e.week,e.member,e.mode,e.entry_key,f.slot,f.ord,w.locks_at,w.finalised
  from public_gameplay.gridiron_entries e join public_gameplay.gridiron_weeks w using(season,week)
  cross join lateral jsonb_array_elements(e.slots) with ordinality f(slot,ord)
  where w.published and (w.locks_at>statement_timestamp() or (e.season=2026 and e.week=13)
    or e.member=(select ev.to_member from commercial_billing.ownership_events ev where ev.card=(f.slot->>'card')::uuid
      and ev.created_at<=w.locks_at order by ev.created_at desc,ev.id desc limit 1));
revoke all on public_gameplay.gridiron_slots from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;

create function public_gameplay.gridiron_board(yr integer,wk integer,fmt text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid := public_gameplay.identity(); r public_gameplay.gridiron_weeks; answer jsonb;
begin
  if u is null or launch_transition.identity_allowed(u) is not true or fmt not in ('OPEN','SALARY_CAP') or fmt is null or not exists
    (select 1 from public_gameplay.sports where sport='nfl' and visible and play_enabled) then raise exception 'Sport unavailable'; end if;
  select * into r from public_gameplay.gridiron_weeks where season=yr and published
    and (wk is null or week=wk)
    order by (locks_at<=statement_timestamp()) desc,
      case when locks_at<=statement_timestamp() then week end desc, week asc limit 1;
  if not found then return jsonb_build_object('weeks','[]'::jsonb); end if;
  with scores as materialized (
    select e.week,e.member,e.entry_key,e.finalised,
      sum(round(p.base_cents::numeric*(e.slot->>'tenths')::int/10))::int as points,
      count(p.base_cents)::int as played,count(*)::int as selected
    from public_gameplay.gridiron_slots e
    left join public_gameplay.gridiron_points p on p.season=e.season and p.week=e.week and p.player=(e.slot->>'player')::uuid
    where e.season=yr and e.mode=fmt and e.week<=r.week and e.locks_at<=statement_timestamp()
    group by e.week,e.member,e.entry_key,e.finalised
  ), totals as (
    select member, (array_agg(entry_key order by week desc))[1] as entry_key,
      sum(points)::int as points, count(points)::int as played, count(*)::int as selected
    from scores group by member
  ), compared as (
    select 'round' as period,member,entry_key,points,played,selected from scores where week=r.week
    union all select 'season',member,entry_key,points,played,selected from totals
  ), ranked as (
    select *,case when points is not null then rank() over(partition by period order by points desc nulls last) end as place,
      row_number() over(partition by period order by points desc nulls last,entry_key) as n from compared
  ), visible_rows as (
    select period,n,jsonb_build_object('key',entry_key,'name',coalesce(nullif(t.name,''),'Team '||upper(left(entry_key::text,6))),
      'mine',member=u,'points',points,'played',played,'selected',selected,'rank',place) as item
    from ranked left join beta_fantasy.team_names t on t.user_id=member where n<=100 or member=u
  )
  select jsonb_build_object('weeks',(select jsonb_agg(jsonb_build_object('week',week,'opens',opens_at,'locks',locks_at,'final',finalised) order by week)
    from public_gameplay.gridiron_weeks where season=yr and published),
    'week',r.week,'serverTime',statement_timestamp(),'roundRows',coalesce((select jsonb_agg(item order by n) from visible_rows where period='round'),'[]'),
    'seasonRows',coalesce((select jsonb_agg(item order by n) from visible_rows where period='season'),'[]'),
    'seasonProvisional',exists(select 1 from scores where not finalised or played<selected),
    'players',coalesce((select jsonb_agg((e.slot-'card')||jsonb_build_object('points',case when r.locks_at<=statement_timestamp()
      then round(p.base_cents::numeric*(e.slot->>'tenths')::int/10)::int end) order by e.ord)
      from public_gameplay.gridiron_slots e
      left join public_gameplay.gridiron_points p on p.season=e.season and p.week=e.week and p.player=(e.slot->>'player')::uuid
      where e.season=yr and e.week=r.week and member=u and mode=fmt),'[]')) into answer;
  return answer;
end $$;
revoke all on function public_gameplay.gridiron_board(integer,integer,text), public_gameplay.gridiron_team(integer,integer,text,integer,jsonb)
  from public,anon,authenticated,service_role,docked_beta_app,docked_commercial_app;
grant execute on function public_gameplay.gridiron_board(integer,integer,text), public_gameplay.gridiron_team(integer,integer,text,integer,jsonb) to docked_app;

-- The collector sees player IDs only. No customer IDs, entries or drafts are exposed.
create function public_gameplay.gridiron_scoring_targets(yr integer)
returns table(wk integer, player uuid, provider text, pos text)
language sql stable security definer set search_path='' as $$
  select distinct w.week,(s->>'player')::uuid,n.provider_id,s->>'position'
  from public_gameplay.gridiron_weeks w join public_gameplay.gridiron_entries e using(season,week)
  cross join lateral jsonb_array_elements(e.slots) s
  join nfl_roster.current_evidence n on n.player_id::text=s->>'player' and n.identity_verified
  where w.season=yr and w.published and w.locks_at<=statement_timestamp()
$$;
create function public_gameplay.gridiron_apply_stats(yr integer,raw_key bigint,updates jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare src record; changed integer;
begin
  if jsonb_typeof(updates) is distinct from 'array' or jsonb_array_length(updates)>20000 then raise exception 'Invalid score batch'; end if;
  select r.body_hash,c.checked_at into strict src from sports_feed.raw_revisions r
    join sports_feed.postgame_cache c on c.raw_id=r.id and c.resource=r.resource
    where r.id=raw_key and r.provider='nflverse' and r.expires_at>clock_timestamp()
    and c.checked_at>clock_timestamp()-interval '24 hours' and r.body->>'dataset'='weekly' and (r.body->>'season')::int=yr for share of c;
  with incoming as (select * from jsonb_to_recordset(updates) as i(wk int,player uuid,base int,game text)),
  written as (
    insert into public_gameplay.gridiron_points(season,week,player,base_cents,source_ref,observed_at)
    select yr,i.wk,i.player,i.base,src.body_hash,src.checked_at from incoming i
    join (select distinct wk,player from public_gameplay.gridiron_scoring_targets(yr)) t using(wk,player)
    where i.base is null or exists (select 1 from sports_feed.completions c where c.game_id=i.game)
    on conflict(season,week,player) do update set base_cents=excluded.base_cents,source_ref=excluded.source_ref,observed_at=excluded.observed_at
    where public_gameplay.gridiron_points.observed_at<=excluded.observed_at
      and public_gameplay.gridiron_points.base_cents is distinct from excluded.base_cents
    returning week), reopened as (
      update public_gameplay.gridiron_weeks w set finalised=false where w.season=yr and w.finalised
      and w.week in(select week from written) returning week)
  select count(*) into changed from written;
  return changed;
end $$;
revoke all on function public_gameplay.gridiron_scoring_targets(integer),public_gameplay.gridiron_apply_stats(integer,bigint,jsonb)
 from public,anon,authenticated,service_role,docked_app,docked_commercial_app,docked_beta_app;
grant usage on schema public_gameplay to docked_nfl_worker;
grant execute on function public_gameplay.gridiron_scoring_targets(integer),public_gameplay.gridiron_apply_stats(integer,bigint,jsonb) to docked_nfl_worker;
