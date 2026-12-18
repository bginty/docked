-- Only the scheduler can create a run without an owner. Provision a dedicated
-- login separately. The customer and manual owner connections keep their grants.
create role docked_gridiron_scheduler nologin noinherit;
create schema gridiron_jobs;
revoke all on schema gridiron_jobs from public;
grant usage on schema gridiron_jobs to docked_gridiron_scheduler;

alter table private.gridiron_refreshes alter column actor drop not null;
comment on column private.gridiron_refreshes.actor is 'MFA owner ID for manual checks. NULL for a scheduled postgame run.';

-- Share the same lease, validation, scoring and breakdown writes for both paths.
-- These three invoker functions have no grant to either caller.
create function private.gridiron_refresh_impl(actor_id uuid,yr int,wk int,action text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare w int; run private.gridiron_refreshes; prev jsonb; targets jsonb;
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
  if action='status' then return jsonb_build_object('week',w,'state',case when run.state='running' and run.started_at<=clock_timestamp()-interval '5 minutes' then 'interrupted' else coalesce(run.state,'ready') end,'checked',coalesce(run.finished_at,run.started_at),'result',run.receipt - 'etag' - 'scheduleTag' - 'scope' - 'sourceHash' - 'finals',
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

create function private.gridiron_finish_impl(actor_id uuid,run_id uuid,report jsonb,points jsonb) returns jsonb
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
  update public_gameplay.gridiron_weeks set finalised=(coalesce((report->>'awaitingStats')::int,0)=0 and final_count=(report->>'total')::int and selected_count>0 and resolved_count=selected_count
    and (report->>'scored')::int in (resolved_count, resolved_count-confirmed_zeros))
    where season=r.season and week=r.week;
  summary:=report||jsonb_build_object('updated',n,'completed',final_count,'selected',selected_count,'scored',resolved_count);
  update private.gridiron_refreshes set state='saved',finished_at=clock_timestamp(),receipt=summary where id=run_id;
  return jsonb_build_object('state','saved','week',r.week,'checked',clock_timestamp(),'result',summary-'scope'-'etag'-'scheduleTag'-'sourceHash'-'finals');
end $$;

create function private.gridiron_finish_cards_impl(actor_id uuid,run_id uuid,report jsonb,points jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r private.gridiron_refreshes; answer jsonb;
begin
  select * into strict r from private.gridiron_refreshes where id=run_id and actor is not distinct from actor_id for update;
  if r.state<>'running' then return jsonb_build_object('state',r.state,'week',r.week); end if;
  -- Existing finish validates the final games, player targets, hash, owner and run lease.
  -- An invalid breakdown rolls back the entire finish, including the original points write.
  answer:=private.gridiron_finish_impl(actor_id,run_id,report,points);
  if answer->>'state'<>'saved' then return answer; end if;
  if exists (select from jsonb_to_recordset(points) i(base integer,parts jsonb)
    where jsonb_typeof(i.parts) is distinct from 'array' or jsonb_array_length(i.parts)>12
       or i.base<>(select coalesce(sum(p.centipoints),0) from jsonb_to_recordset(i.parts) p(centipoints integer))
       or exists (select from jsonb_to_recordset(i.parts) p(statistic text,quantity integer,centipoints integer)
         where p.statistic is null or p.quantity is null or p.centipoints is null or p.quantity=0
           or p.statistic not in ('passing_yards','passing_touchdowns','interceptions_thrown','passing_two_point_conversions',
             'rushing_yards','rushing_touchdowns','rushing_two_point_conversions','receiving_yards','receptions',
             'receiving_touchdowns','receiving_two_point_conversions','fumbles_lost')
         )
       or jsonb_array_length(i.parts)<>(select count(distinct p.statistic) from jsonb_to_recordset(i.parts) p(statistic text)))
    then raise exception 'Invalid scoring breakdown'; end if;
  insert into private.gridiron_card_lines(season,week,player,source_hash,base_cents,parts)
    select r.season,r.week,i.player,report->>'sourceHash',i.base,i.parts from jsonb_to_recordset(points) i(player uuid,base integer,parts jsonb)
    on conflict(season,week,player) do update set source_hash=excluded.source_hash, base_cents=excluded.base_cents,parts=excluded.parts
    where (gridiron_card_lines.source_hash,gridiron_card_lines.base_cents,gridiron_card_lines.parts)
      is distinct from (excluded.source_hash,excluded.base_cents,excluded.parts);
  return answer;
end $$;

revoke all on function private.gridiron_refresh_impl(uuid,int,int,text),
 private.gridiron_finish_impl(uuid,uuid,jsonb,jsonb),private.gridiron_finish_cards_impl(uuid,uuid,jsonb,jsonb)
 from public,anon,authenticated,service_role,docked_app,docked_commercial_app,docked_beta_app,docked_nfl_worker,docked_gridiron_scheduler;

-- Keep existing grants and the session/MFA gate on all three owner entry points.
create or replace function private.owner_gridiron_refresh(yr int,wk int,action text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=private.public_owner_actor();
begin
  if actor_id is null then raise exception 'Owner required'; end if;
  return private.gridiron_refresh_impl(actor_id,yr,wk,action);
end $$;

create or replace function private.owner_gridiron_finish(run_id uuid,report jsonb,points jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=private.public_owner_actor();
begin
  if actor_id is null then raise exception 'Owner required'; end if;
  return private.gridiron_finish_impl(actor_id,run_id,report,points);
end $$;

create or replace function private.owner_gridiron_finish_cards(run_id uuid,report jsonb,points jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=private.public_owner_actor();
begin
  if actor_id is null then raise exception 'Owner required'; end if;
  return private.gridiron_finish_cards_impl(actor_id,run_id,report,points);
end $$;

-- Use Sydney-independent timestamps. Between game windows, back off to hourly.
-- Allow unconfirmed Week 18 times without interpreting them as a completed game.
create function gridiron_jobs.claim() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  t timestamptz:=statement_timestamp();
  due int;
begin
  select w.week into due
  from public_gameplay.gridiron_weeks w
  cross join lateral (
    select max(k.kickoff) last_start, bool_or(k.kickoff is null) unconfirmed,
      bool_or(k.kickoff between t-interval '18 hours' and t-interval '2 hours') active
    from private.gridiron_club_kickoffs k where k.season=w.season and k.week=w.week
  ) games
  left join lateral (
    select started_at from private.gridiron_refreshes r where r.season=w.season and r.week=w.week
    order by started_at desc limit 1
  ) recent on true
  where w.season=2026 and w.week between 15 and 18 and w.published and not w.finalised
    and w.locks_at<=t-interval '2 hours'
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

create function gridiron_jobs.finish(run_id uuid,report jsonb,points jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r private.gridiron_refreshes; expected int;
begin
  select * into strict r from private.gridiron_refreshes
    where id=run_id and actor is null and season=2026 and week between 15 and 18 for update;
  if r.state<>'running' then return jsonb_build_object('state',r.state,'week',r.week); end if;
  if report is null then
    return private.gridiron_finish_impl(null,run_id,null,null);
  end if;
  perform 1 from public_gameplay.gridiron_weeks where season=r.season and week=r.week
    and published and not finalised for update;
  if not found then raise exception 'Scheduled round closed'; end if;
  select count(distinct game_id) into expected from private.gridiron_club_kickoffs
    where season=r.season and week=r.week;
  if expected=0 or (report->>'total')::int is distinct from expected or
    jsonb_typeof(report->'finals') is distinct from 'array' or
    (report->>'awaitingStats')::int is null or (report->>'awaitingStats')::int not between 0 and jsonb_array_length(report->'finals') or
    jsonb_array_length(report->'finals')<>(select count(distinct game) from jsonb_array_elements_text(report->'finals') f(game))
    then raise exception 'Incomplete schedule'; end if;
  return private.gridiron_finish_cards_impl(null,run_id,report,points);
end $$;

revoke all on function gridiron_jobs.claim(),gridiron_jobs.finish(uuid,jsonb,jsonb)
 from public,anon,authenticated,service_role,docked_app,docked_commercial_app,docked_beta_app,docked_nfl_worker;
grant execute on function gridiron_jobs.claim(),gridiron_jobs.finish(uuid,jsonb,jsonb) to docked_gridiron_scheduler;
