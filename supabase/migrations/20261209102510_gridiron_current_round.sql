set local lock_timeout='2s';
set local statement_timeout='6s';
do $check$ begin if (select md5(prosrc) from pg_proc where oid='public_gameplay.gridiron_board(integer,integer,text)'::regprocedure) is distinct from '9d06b9c626308f461f300cada058c5fa' then raise exception 'Gridiron board changed since review'; end if; end $check$;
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
  select jsonb_build_object('weeks',(select jsonb_agg(jsonb_build_object('week',week,'opens',opens_at,'locks',locks_at,'final',finalised) order by week)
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
  return answer;
end $function$;
