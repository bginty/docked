-- Bind the verified calendar produced by scripts/gridiron-kickoff-calendar.py to $1.
-- Run inside a transaction. The prior verified calendar stays effective if any guard fails.
select set_config('docked.reviewed_gridiron_calendar', $1::jsonb::text, true);
do $calendar$
declare
  c jsonb := current_setting('docked.reviewed_gridiron_calendar')::jsonb;
  yr integer := (c->>'season')::int;
  wk integer := (c->>'week')::int;
  w public_gameplay.gridiron_weeks;
  staged jsonb;
  first_game timestamptz;
  last_game timestamptz;
  verified_at timestamptz;
  club_count integer;
  game_count integer;
begin
  select * into strict w from public_gameplay.gridiron_weeks where season=yr and week=wk for update;
  verified_at:=clock_timestamp();
  if (jsonb_typeof(c->'teams')='object' and jsonb_typeof(c->'playerClubs')='object'
    and (c->'sourceHashes'->>'league') ~ '^[a-f0-9]{64}$'
    and (c->'sourceHashes'->>'schedule') ~ '^[a-f0-9]{64}$'
    and (c->'sourceHashes'->>'rosters') ~ '^[a-f0-9]{64}$'
    and c->>'observedRosterWeek' is not null) is not true then raise exception 'Verified calendar evidence required'; end if;
  if w.finalised or yr<>2026 or wk not between 14 and 18 or not w.published
    or (c->>'observedRosterWeek')::int not between wk-1 and wk then raise exception 'Unexpected round for activation'; end if;
  select count(*), count(distinct g->>'game'),min((g->>'kickoff')::timestamptz),max((g->>'kickoff')::timestamptz)
    into club_count,game_count,first_game,last_game from jsonb_each(c->'teams') t(club,g);
  if club_count<>32 or game_count not between 12 and 16 or first_game>=last_game or last_game<=verified_at
    or exists(select from jsonb_each(c->'teams') t(club,g) where g->>'game' is null and (g->>'kickoff')::timestamptz<>last_game)
    or first_game<=w.opens_at or abs(extract(epoch from (first_game-w.locks_at)))>86400
    or exists(select from jsonb_each(c->'teams') t(club,g) where club!~'^[A-Z]{2,3}$' or g->>'kickoff' is null)
    or exists(select from jsonb_each(c->'teams') t(club,g) where g->>'game' is not null group by g->>'game' having count(*)<>2 or count(distinct g->>'kickoff')<>1)
    then raise exception 'Invalid calendar boundaries or matchups'; end if;
  if (w.rolling_until is null or first_game<>w.locks_at) and least(first_game,w.locks_at)<=verified_at
    then raise exception 'Entry deadline already reached'; end if;
  with identities as (
    select distinct player_id, snapshot->>'providerId' gsis from commercial_billing.definitions
      where sport='nfl' and snapshot->>'synthetic'='false' and snapshot->>'providerId' ~ '^00-[0-9]+$'
  ) select coalesce(jsonb_agg(jsonb_build_object('player',i.player_id,'club',p.club,'game',g.item->>'game',
      'kickoff',g.item->>'kickoff') order by i.player_id),'[]') into staged from identities i
    join jsonb_each_text(c->'playerClubs') p(pid,club) on p.pid=i.gsis
    join jsonb_each(c->'teams') g(club,item) on g.club=p.club;
  if jsonb_array_length(staged)<300 then raise exception 'Unexpectedly low player coverage'; end if;
  -- Never reopen a locked player through a roster transfer, corrected time or loss of a mapping.
  if exists(with incoming as (select * from jsonb_to_recordset(staged) n(player uuid,club text,game text,kickoff timestamptz)),
    existing as (select * from private.gridiron_player_deadlines where season=yr and week=wk)
    select from existing o full join incoming n using(player)
    where coalesce(o.kickoff,w.locks_at)<>coalesce(n.kickoff,first_game)
      and least(coalesce(o.kickoff,w.locks_at),coalesce(n.kickoff,first_game))<=verified_at)
    then raise exception 'A correction crosses a player lock; retain the existing calendar for review'; end if;
  if exists(select from private.gridiron_player_deadlines d where d.season=yr and d.week=wk
    and not exists(select from jsonb_to_recordset(staged) n(player uuid) where n.player=d.player))
    then raise exception 'Previously verified player missing; review before changing their deadline'; end if;
  insert into private.gridiron_player_deadlines(season,week,player,club,game,kickoff)
    select yr,wk,n.player,n.club,n.game,n.kickoff from jsonb_to_recordset(staged) n(player uuid,club text,game text,kickoff timestamptz)
    on conflict(season,week,player) do update set club=excluded.club,game=excluded.game,kickoff=excluded.kickoff
      where (gridiron_player_deadlines.club,gridiron_player_deadlines.game,gridiron_player_deadlines.kickoff)
        is distinct from (excluded.club,excluded.game,excluded.kickoff);
  update public_gameplay.gridiron_weeks set locks_at=first_game,rolling_until=last_game where season=yr and week=wk;
  insert into private.audit_events(actor,action,subject,details) values('approved-release-operator','gridiron_verified_game_locks',
    format('%s-week-%s',yr,wk),jsonb_build_object('games',game_count,'matchedPlayers',jsonb_array_length(staged),
    'rosterWeek',c->'observedRosterWeek','sourceHashes',c->'sourceHashes','entryDeadline',first_game,'lastKickoff',last_game));
end $calendar$;
