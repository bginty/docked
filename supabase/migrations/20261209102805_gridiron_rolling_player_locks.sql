-- Only weeks with a verified game calendar opt into individual kickoff locks.
alter table public_gameplay.gridiron_weeks add column rolling_until timestamptz
  check (rolling_until is null or rolling_until >= locks_at);
alter table public_gameplay.gridiron_weeks add column rolling_edits_paused boolean not null default false;
alter table public_gameplay.gridiron_entries add column edit_revision integer not null default 0;
create table private.gridiron_player_deadlines (
  season integer not null, week integer not null, player uuid not null,
  club text not null, game text, kickoff timestamptz not null,
  primary key(season,week,player), foreign key(season,week) references public_gameplay.gridiron_weeks
);
alter table private.gridiron_player_deadlines enable row level security;
revoke all on private.gridiron_player_deadlines from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;

-- Older rounds use the round cutoff. Each rolling slot retains its owner's entitlement at its own kickoff.
create or replace view public_gameplay.gridiron_slots with (security_invoker=true) as
  select e.season,e.week,e.member,e.mode,e.entry_key,f.slot,f.ord,w.locks_at,w.finalised
  from public_gameplay.gridiron_entries e join public_gameplay.gridiron_weeks w using(season,week)
  cross join lateral jsonb_array_elements(e.slots) with ordinality f(slot,ord)
  left join private.gridiron_player_deadlines t on w.rolling_until is not null
    and t.season=e.season and t.week=e.week and t.player=(f.slot->>'player')::uuid
  where w.published and (coalesce(t.kickoff,w.locks_at)>statement_timestamp() or (e.season=2026 and e.week=13)
    or e.member=(select ev.to_member from commercial_billing.ownership_events ev where ev.card=(f.slot->>'card')::uuid
      and ev.created_at<=coalesce(t.kickoff,w.locks_at) order by ev.created_at desc,ev.id desc limit 1));

create function private.gridiron_rolling_team(yr integer,wk integer,fmt text,expected integer,picks jsonb)
returns jsonb language plpgsql security definer set search_path='' as $rolling$
declare
  u uuid := public_gameplay.identity();
  w public_gameplay.gridiron_weeks;
  e public_gameplay.gridiron_entries;
  other_fmt text := case fmt when 'OPEN' then 'SALARY_CAP' else 'OPEN' end;
  inventory jsonb; cfg jsonb; pool jsonb; chosen jsonb; prior jsonb; frozen jsonb;
  fixed jsonb; other_ids text[]; checked_at timestamptz; rev integer;
  matches integer; players integer; positions integer; payroll bigint;
begin
  select * into strict w from public_gameplay.gridiron_weeks where season=yr and week=wk and published for share;
  if w.rolling_until is null or w.finalised or clock_timestamp()<w.opens_at or clock_timestamp()>=w.rolling_until then
    raise exception 'Round locked'; end if;
  if picks is not null then
    if w.rolling_edits_paused then raise exception 'Round edits paused'; end if;
    if jsonb_typeof(picks)<>'array' or jsonb_array_length(picks)>7 or expected is null or expected<0 then raise exception 'Invalid cards'; end if;
    if current_setting('transaction_isolation') not in ('read committed','read uncommitted') then
      raise exception 'Team changed' using errcode='40001'; end if;
    perform pg_advisory_xact_lock(hashtextextended(u::text||':nfl',0));
    perform 1 from commercial_billing.cards c where c.owner_id=u and c.id in
      (select (p->>'card')::uuid from jsonb_array_elements(picks) p) order by c.id for share;
  end if;
  -- Reuse member access, recovery holds, collection eligibility, listings and current sport rules.
  inventory:=public_gameplay.personal_team('nfl',fmt,null,null);
  cfg:=inventory->'configuration';
  select * into e from public_gameplay.gridiron_entries where season=yr and week=wk and member=u and mode=fmt;
  checked_at:=clock_timestamp();
  if checked_at>=w.locks_at and (e.member is null or (e.saved_at<w.locks_at and jsonb_array_length(e.slots)=0)) then
    raise exception 'Round entry closed'; end if;
  rev:=coalesce(e.edit_revision,0);
  if picks is not null and expected<>rev then raise exception 'Team changed' using errcode='40001'; end if;
  select array(select s->>'card' from public_gameplay.gridiron_entries t cross join lateral jsonb_array_elements(t.slots) s
    where t.season=yr and t.week=wk and t.member=u and t.mode=other_fmt) into other_ids;
  select coalesce(jsonb_agg(s),'[]') into fixed from jsonb_array_elements(e.slots) s
    left join private.gridiron_player_deadlines d on d.season=yr and d.week=wk and d.player=(s->>'player')::uuid
    where coalesce(d.kickoff,w.locks_at)<=checked_at;
  -- A transferred or listed card already locked in this entry must still appear, count towards salary and retain its exact slot.
  with cards as (
    select c as card from jsonb_array_elements(inventory->'cards') c
    union all
    select jsonb_build_object('id',f->>'card','sport','nfl','player_id',f->>'player','name',f->>'name',
      'position',f->>'position','team',f->>'team','tier',f->>'tier','serial',b.serial,'status','active','listed',false)
      from jsonb_array_elements(fixed) f join commercial_billing.cards b on b.id=(f->>'card')::uuid
      where not exists(select from jsonb_array_elements(inventory->'cards') c where c->>'id'=f->>'card')
  ) select coalesce(jsonb_agg(c.card || jsonb_build_object('lockAt',coalesce(d.kickoff,w.locks_at),
    'lockReason',case when d.player is null then 'unconfirmed' when d.game is null then 'bye' else 'kickoff' end,
    'usedInMode',case when (c.card->>'id')=any(other_ids) then other_fmt end) order by c.card->>'name',c.card->>'id'),'[]')
    into pool from cards c left join private.gridiron_player_deadlines d on d.season=yr and d.week=wk and d.player=(c.card->>'player_id')::uuid;
  if picks is null then
    if e.member is not null then prior:=e.slots;
    else
      select slots into prior from public_gameplay.gridiron_entries
        where season=yr and week<wk and mode=fmt and member=u order by week desc limit 1;
    end if;
    if prior is null then chosen:=inventory->'selections';
    else
      select coalesce(jsonb_agg(jsonb_build_object('slot',s->>'slot','card',s->>'card') order by n),'[]') into chosen
      from jsonb_array_elements(prior) with ordinality a(s,n)
      where exists(select from jsonb_array_elements(pool) c where c->>'id'=s->>'card');
    end if;
  else
    select count(*),count(distinct c->>'player_id'),count(distinct p->>'slot'),coalesce(sum((cfg->'salaries'->>(c->>'tier'))::int),0)
      into matches,players,positions,payroll from jsonb_array_elements(picks) p
      join jsonb_array_elements(cfg->'slots') s on s->>'id'=p->>'slot'
      join jsonb_array_elements(pool) c on c->>'id'=p->>'card' and (s->'positions') ? (c->>'position')
      where cfg->'salaries' ? (c->>'tier');
    if matches<>jsonb_array_length(picks) or matches<>players or matches<>positions or
      (fmt='SALARY_CAP' and payroll>(cfg->>'salaryCap')::integer) then raise exception 'Invalid cards, positions or salary'; end if;
    if exists(select from jsonb_array_elements(picks) p where (p->>'card')=any(other_ids)) then raise exception 'Copy used in other lineup'; end if;
    select coalesce(jsonb_agg(coalesce((select s from jsonb_array_elements(e.slots) s where s->>'card'=p->>'card' and s->>'slot'=p->>'slot'),
      jsonb_build_object('card',p->>'card','slot',p->>'slot','player',c->>'player_id','name',c->>'name','position',c->>'position',
        'team',def.snapshot->>'team','tier',c->>'tier','tenths',(rules.document->'rarities'->(c->>'tier')->>'multiplierTenths')::int))
      order by n),'[]') into frozen from jsonb_array_elements(picks) with ordinality a(p,n)
      join jsonb_array_elements(pool) c on c->>'id'=p->>'card'
      join commercial_billing.cards b on b.id=(c->>'id')::uuid
      join commercial_billing.definitions def on def.id=b.definition
      join credits_sandbox.rarity_configuration rules on rules.version='docked-lifetime-rarity-v1';
    if jsonb_array_length(frozen)<>matches or exists(select from jsonb_array_elements(frozen) f where ((f->>'tenths')::int between 10 and 15) is not true)
      then raise exception 'Round card configuration unavailable'; end if;
    -- Recheck the symmetric difference at the time of the write, including time spent waiting on other saves.
    checked_at:=clock_timestamp();
    if checked_at>=w.rolling_until then raise exception 'Round locked'; end if;
    if checked_at>=w.locks_at and (e.member is null or (e.saved_at<w.locks_at and jsonb_array_length(e.slots)=0)) then
      raise exception 'Round entry closed'; end if;
    if exists(with old_picks as (select s->>'slot' slot,s->>'card' card,(s->>'player')::uuid player from jsonb_array_elements(e.slots) s),
      new_picks as (select s->>'slot' slot,s->>'card' card,(s->>'player')::uuid player from jsonb_array_elements(frozen) s),
      changed as ((select * from old_picks except select * from new_picks) union all (select * from new_picks except select * from old_picks))
      select from changed c left join private.gridiron_player_deadlines d on d.season=yr and d.week=wk and d.player=c.player
      where coalesce(d.kickoff,w.locks_at)<=checked_at) then raise exception 'Player locked'; end if;
    rev:=rev+1;
    insert into public_gameplay.gridiron_entries(season,week,member,mode,slots,saved_at,edit_revision)
      values(yr,wk,u,fmt,frozen,checked_at,rev) on conflict(season,week,mode,member) do update
      set slots=excluded.slots,saved_at=excluded.saved_at,edit_revision=excluded.edit_revision;
    chosen:=picks;
  end if;
  return jsonb_build_object('cards',pool,'configuration',cfg,'revision',rev,'selections',coalesce(chosen,'[]'),
    'serverTime',checked_at,'rolling',true);
end $rolling$;
revoke all on function private.gridiron_rolling_team(integer,integer,text,integer,jsonb)
  from public,anon,authenticated,docked_app,service_role,docked_beta_app,docked_commercial_app;

create or replace function public_gameplay.gridiron_team(yr integer,wk integer,fmt text,expected integer,picks jsonb)
returns jsonb language plpgsql security definer set search_path='' as $team$
declare u uuid := public_gameplay.identity(); r public_gameplay.gridiron_weeks; draft jsonb; frozen jsonb; checked_at timestamptz;
begin
  select * into strict r from public_gameplay.gridiron_weeks where season=yr and week=wk and published for share;
  if r.rolling_until is not null then return private.gridiron_rolling_team(yr,wk,fmt,expected,picks); end if;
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
end $team$;

CREATE OR REPLACE FUNCTION public_gameplay.gridiron_board(yr integer, wk integer, fmt text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := public_gameplay.identity(); r public_gameplay.gridiron_weeks; answer jsonb;
begin
  if u is null or launch_transition.identity_allowed(u) is not true or fmt not in ('OPEN','SALARY_CAP') or fmt is null or not exists
    (select 1 from public_gameplay.sports where sport='nfl' and visible and play_enabled) then raise exception 'Sport unavailable'; end if;
  select * into r from public_gameplay.gridiron_weeks where season=yr and published
    and (wk is null or week=wk)
    -- Keep the current round during play, then advance to the next published round.
    order by case when finalised then 2 when locks_at <= statement_timestamp() then 0 else 1 end,
      case when finalised or locks_at <= statement_timestamp() then week end desc,
      week asc limit 1;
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
  select jsonb_build_object('weeks',(select jsonb_agg(jsonb_build_object('week',week,'opens',opens_at,'locks',locks_at,'final',finalised,'rollingUntil',rolling_until) order by week)
    from public_gameplay.gridiron_weeks where season=yr and published),
    'week',r.week,'serverTime',statement_timestamp(),'roundRows',coalesce((select jsonb_agg(item order by n) from visible_rows where period='round'),'[]'),
    'seasonRows',coalesce((select jsonb_agg(item order by n) from visible_rows where period='season'),'[]'),
    'seasonProvisional',exists(select 1 from scores where not finalised or played<selected),
    'postgame',(select jsonb_build_object('completed',(receipt->>'completed')::int,'total',(receipt->>'total')::int,'checked',finished_at)
      from private.gridiron_refreshes where season=yr and week=r.week and state='saved' order by started_at desc limit 1),
    'players',coalesce((select jsonb_agg((e.slot-'card')||jsonb_build_object('points',case when r.locks_at<=statement_timestamp()
      then round(p.base_cents::numeric*(e.slot->>'tenths')::int/10)::int end) order by e.ord)
      from public_gameplay.gridiron_slots e
      left join public_gameplay.gridiron_points p on p.season=e.season and p.week=e.week and p.player=(e.slot->>'player')::uuid
      where e.season=yr and e.week=r.week and member=u and mode=fmt),'[]')) into answer;
  if r.rolling_until is not null then
    answer:=answer||jsonb_build_object('nextPlayerLock',(select min(kickoff) from private.gridiron_player_deadlines
        where season=yr and week=r.week and kickoff>statement_timestamp()),
      'editsPaused',r.rolling_edits_paused,'canEdit',not r.rolling_edits_paused and not r.finalised and statement_timestamp()>=r.opens_at and statement_timestamp()<r.rolling_until and
        (statement_timestamp()<r.locks_at or exists(select 1 from public_gameplay.gridiron_entries e
          where e.season=yr and e.week=r.week and e.member=u and e.mode=fmt and (jsonb_array_length(e.slots)>0 or e.saved_at>=r.locks_at))));
  end if;
  return answer;
end $function$;
