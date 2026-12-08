create or replace function private.owner_gridiron_refresh(yr int,wk int,action text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=private.public_owner_actor(); w int; run private.gridiron_refreshes; prev jsonb; targets jsonb;
begin
  if yr is distinct from 2026 or action is null or action not in ('status','start') then raise exception 'Invalid request'; end if;
  select week into w from public_gameplay.gridiron_weeks where season=yr and published and locks_at<=clock_timestamp()
    and (wk is null or wk=week) order by week desc limit 1;
  if w is null then return jsonb_build_object('state','no-round'); end if;
  if action='start' then
    perform 1 from public_gameplay.gridiron_weeks where season=yr and week=w and published for update;
    if not found then return jsonb_build_object('state','no-round'); end if;
  end if;
  select * into run from private.gridiron_refreshes where season=yr and week=w order by started_at desc limit 1;
  if action='status' then return jsonb_build_object('week',w,'state',case when run.state='running' and run.started_at<=clock_timestamp()-interval '5 minutes' then 'interrupted' else coalesce(run.state,'ready') end,'checked',coalesce(run.finished_at,run.started_at),'result',run.receipt - 'etag' - 'scope' - 'sourceHash' - 'finals',
    'weeks',(select jsonb_agg(week order by week desc) from public_gameplay.gridiron_weeks where season=yr and published and locks_at<=clock_timestamp())); end if;
  if run.started_at>clock_timestamp()-interval '5 minutes' then return jsonb_build_object('state','cooldown','retryAt',run.started_at+interval '5 minutes','week',w); end if;
  select receipt into prev from private.gridiron_refreshes where season=yr and week=w and state='saved' order by started_at desc limit 1;
  prev:=coalesce(prev,'{}'::jsonb)||jsonb_build_object('scoredPlayers',(select coalesce(jsonb_agg(player),'[]') from public_gameplay.gridiron_points where season=yr and week=w and base_cents is not null
    -- The provider can omit a reviewed non-participant. Every provider score still requires a source row.
    and not (base_cents=0 and source_ref ~ '^confirmed-no-stats:[0-9a-f]{64}$')));
  select coalesce(jsonb_agg(to_jsonb(t)),'[]') into targets from public_gameplay.gridiron_scoring_targets(yr) t where t.wk=w;
  if jsonb_array_length(targets)=0 then return jsonb_build_object('week',w,'state','no-targets'); end if;
  insert into private.gridiron_refreshes(season,week,actor) values(yr,w,actor_id) returning * into run;
  return jsonb_build_object('state','started','week',w,'run',run.id,'targets',targets,'previous',prev);
end $$;

create or replace function private.owner_gridiron_finish(run_id uuid,report jsonb,points jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=private.public_owner_actor(); r private.gridiron_refreshes; n int; final_count int; selected_count int; resolved_count int; confirmed_zeros int; summary jsonb;
begin
  select * into strict r from private.gridiron_refreshes where id=run_id and actor=actor_id for update;
  if r.state<>'running' then return jsonb_build_object('state',r.state,'week',r.week); end if;
  perform 1 from public_gameplay.gridiron_weeks where season=r.season and week=r.week and published for update;
  if not found or r.started_at<=clock_timestamp()-interval '5 minutes' or exists(select from private.gridiron_refreshes where season=r.season and week=r.week and started_at>r.started_at) then raise exception 'Refresh expired'; end if;
  if report is null then
    update private.gridiron_refreshes set state='failed',finished_at=clock_timestamp() where id=run_id;
    return jsonb_build_object('state','failed','week',r.week);
  end if;
  if jsonb_typeof(points) is distinct from 'array' or jsonb_array_length(points)>2000 or jsonb_typeof(report->'finals') is distinct from 'array' then raise exception 'Invalid batch'; end if;
  final_count:=jsonb_array_length(report->'finals');
  if (report->>'total')::int not between 1 and 16 or final_count>(report->>'total')::int or
    exists(select from jsonb_array_elements_text(report->'finals') f(game) where game !~ ('^'||r.season||'_'||r.week||'_[A-Z]{2,3}_[A-Z]{2,3}$')) or
    exists(select from jsonb_to_recordset(points) i(player uuid,base integer,game text) where i.base is null or i.game is null or not ((report->'finals') ? i.game)
      or not exists(select from public_gameplay.gridiron_scoring_targets(r.season) t where t.wk=r.week and t.player=i.player)) or
    (jsonb_array_length(points)>0 and coalesce(report->>'sourceHash','') !~ '^[0-9a-f]{64}$') then raise exception 'Invalid completed-game evidence'; end if;
  insert into public_gameplay.gridiron_points(season,week,player,base_cents,source_ref,observed_at)
    select r.season,r.week,i.player,i.base,report->>'sourceHash',r.started_at from jsonb_to_recordset(points) i(player uuid,base integer)
    on conflict(season,week,player) do update set base_cents=excluded.base_cents,source_ref=excluded.source_ref,observed_at=excluded.observed_at
    where public_gameplay.gridiron_points.base_cents is distinct from excluded.base_cents
       or public_gameplay.gridiron_points.source_ref ~ '^confirmed-no-stats:[0-9a-f]{64}$';
  get diagnostics n=row_count;
  select count(*), count(p.base_cents),
    count(*) filter (where p.base_cents=0 and p.source_ref ~ '^confirmed-no-stats:[0-9a-f]{64}$')
    into selected_count, resolved_count, confirmed_zeros
    from (select distinct (s.slot->>'player')::uuid as player from public_gameplay.gridiron_slots s
      where s.season=r.season and s.week=r.week) selected
    left join public_gameplay.gridiron_points p on p.season=r.season and p.week=r.week and p.player=selected.player;
  update public_gameplay.gridiron_weeks set finalised=(final_count=(report->>'total')::int and selected_count>0 and resolved_count=selected_count
    and (report->>'scored')::int in (resolved_count, resolved_count-confirmed_zeros))
    where season=r.season and week=r.week;
  summary:=report||jsonb_build_object('updated',n,'completed',final_count,'selected',selected_count,'scored',resolved_count);
  update private.gridiron_refreshes set state='saved',finished_at=clock_timestamp(),receipt=summary where id=run_id;
  return jsonb_build_object('state','saved','week',r.week,'checked',clock_timestamp(),'result',summary-'scope'-'etag'-'sourceHash'-'finals');
end $$;
