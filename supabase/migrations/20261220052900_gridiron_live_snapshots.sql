-- Absolute provisional snapshots; finalisation still requires post-game reconciliation.
create or replace function private.gridiron_finish_impl(actor_id uuid,run_id uuid,report jsonb,points jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare r private.gridiron_refreshes; n int; final_count int; selected_count int; resolved_count int; confirmed_zeros int; summary jsonb;
begin
  select * into strict r from private.gridiron_refreshes where id=run_id and actor is not distinct from actor_id for update;
  if r.state<>'running' then return jsonb_build_object('state',r.state,'week',r.week); end if;
  perform 1 from public_gameplay.gridiron_weeks where season=r.season and week=r.week and published for update;
  if not found or r.started_at<=clock_timestamp()-interval '5 minutes' or exists(select from private.gridiron_refreshes where season=r.season and week=r.week and started_at>r.started_at) then raise exception 'Refresh expired'; end if;
  if report is null then
    update private.gridiron_refreshes set state='failed',finished_at=clock_timestamp() where id=run_id;
    return jsonb_build_object('state','failed','week',r.week);
  end if;
  if jsonb_typeof(points) is distinct from 'array' or jsonb_array_length(points)>2000 or jsonb_typeof(report->'finals') is distinct from 'array' then raise exception 'Invalid batch'; end if;

  -- Live snapshots are separate from completed-game evidence. Both must refer
  -- to this round; only the existing restricted owner/scheduler can submit them.
  if report ? 'liveGames' then
    if jsonb_typeof(report->'liveGames') is distinct from 'array'
      or jsonb_array_length(report->'liveGames')>16
      or (report->>'awaitingReconciliation')::int is null
      or (report->>'awaitingReconciliation')::int not between 0 and 16
      or jsonb_typeof(report->'verifiedPlayers') is distinct from 'array'
      or exists(select from jsonb_array_elements_text(report->'liveGames') g(game)
        where game !~ ('^'||r.season||'_'||r.week||'_[A-Z]{2,3}_[A-Z]{2,3}$')
          or (report->'finals') ? game
          or not exists(select from private.gridiron_club_kickoffs a
            join private.gridiron_club_kickoffs h on a.game_id=h.game_id and a.season=h.season and a.week=h.week
            where a.season=r.season and a.week=r.week and a.club=split_part(game,'_',3)
              and h.club=split_part(game,'_',4) and a.kickoff<=clock_timestamp()))
      or jsonb_array_length(report->'liveGames')<>(select count(distinct game) from jsonb_array_elements_text(report->'liveGames') g(game))
      then raise exception 'Invalid live-game evidence'; end if;
  end if;
  if exists(select from jsonb_to_recordset(points) i(player uuid) group by i.player having count(*)>1)
    then raise exception 'Duplicate score snapshot'; end if;
  if exists(select from private.gridiron_refreshes previous,
    lateral jsonb_array_elements_text(previous.receipt->'finals') f(game)
    where previous.season=r.season and previous.week=r.week and previous.state='saved'
      and not ((report->'finals') ? f.game))
    then raise exception 'Completed game regressed'; end if;
  final_count:=jsonb_array_length(report->'finals');
  if (report->>'total')::int not between 1 and 16 or final_count>(report->>'total')::int or
    exists(select from jsonb_array_elements_text(report->'finals') f(game) where game !~ ('^'||r.season||'_'||r.week||'_[A-Z]{2,3}_[A-Z]{2,3}$')) or
    exists(select from jsonb_to_recordset(points) i(player uuid,base integer,game text) where i.base is null or i.game is null or not (((report->'finals') ? i.game) or (coalesce(report->'liveGames','[]'::jsonb) ? i.game))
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
  update public_gameplay.gridiron_weeks set finalised=(coalesce((report->>'awaitingReconciliation')::int,0)=0
    and (not (report ? 'liveGames') or not exists(select from public_gameplay.gridiron_points p
      where p.season=r.season and p.week=r.week and p.base_cents is not null
        and not (p.base_cents=0 and p.source_ref ~ '^confirmed-no-stats:[0-9a-f]{64}$')
        and not ((report->'verifiedPlayers') ? p.player::text)))
    and coalesce((report->>'awaitingStats')::int,0)=0 and final_count=(report->>'total')::int and selected_count>0 and resolved_count=selected_count
    and (report->>'scored')::int in (resolved_count, resolved_count-confirmed_zeros))
    where season=r.season and week=r.week;
  summary:=report||jsonb_build_object('updated',n,'completed',final_count,'selected',selected_count,'scored',resolved_count);
  update private.gridiron_refreshes set state='saved',finished_at=clock_timestamp(),receipt=summary where id=run_id;
  return jsonb_build_object('state','saved','week',r.week,'checked',clock_timestamp(),'result',summary-'scope'-'etag'-'scheduleTag'-'sourceHash'-'finals');
end $$;

create or replace function gridiron_jobs.claim() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  t timestamptz:=statement_timestamp();
  due int;
begin
  select w.week into due
  from public_gameplay.gridiron_weeks w
  cross join lateral (
    select max(k.kickoff) last_start, bool_or(k.kickoff is null) unconfirmed,
      bool_or(k.kickoff between t-interval '18 hours' and t-interval '5 minutes') active
    from private.gridiron_club_kickoffs k where k.season=w.season and k.week=w.week
  ) games
  left join lateral (
    select started_at from private.gridiron_refreshes r where r.season=w.season and r.week=w.week
    order by started_at desc limit 1
  ) recent on true
  where w.season=2026 and w.week between 15 and 18 and w.published and not w.finalised
    and w.locks_at<=t-interval '5 minutes'
    and t<=greatest(games.last_start, w.locks_at + case when coalesce(games.unconfirmed,true)
      then interval '4 days' else interval '0' end) + interval '72 hours'
    and exists (select from public_gameplay.gridiron_entries e
                where e.season=w.season and e.week=w.week and jsonb_array_length(e.slots)>0)
    and (recent.started_at is null or recent.started_at<=t-case
      when games.active or coalesce(games.unconfirmed,true) or w.locks_at>=t-interval '18 hours'
      then interval '5 minutes' else interval '1 hour' end)
  order by recent.started_at nulls first,w.week desc
  limit 1 for update of w skip locked;
  if due is null then return jsonb_build_object('state','idle'); end if;
  return private.gridiron_refresh_impl(null,2026,due,'start');
end $$;
