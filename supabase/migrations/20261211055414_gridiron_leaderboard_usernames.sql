-- Keep the deployed board's scoring, rolling deadlines and execution grants.
do $migration$
declare
  board text := pg_get_functiondef('public_gameplay.gridiron_board(integer,integer,text)'::regprocedure);
  old_label text := $old$coalesce(nullif(t.name,''),'Team '||upper(left(entry_key::text,6)))$old$;
  old_join text := 'from ranked left join beta_fantasy.team_names t on t.user_id=member';
begin
  if strpos(board,old_label)=0 or strpos(board,old_join)=0 then
    raise exception 'Review the current leaderboard name projection';
  end if;
  board := replace(board,old_join,$joins$from ranked
    left join private.social_profiles viewer on viewer.user_id=u
    left join private.social_profiles entrant on entrant.user_id=ranked.member
      and entrant.status in ('active','restricted')
      and private.social_profile_visible(viewer.id,entrant.id)$joins$);
  execute replace(board,old_label,$label$case when entrant.handle is not null then '@'||entrant.handle else 'Docked member' end$label$);
end $migration$;

-- Retain admission, round locks and legacy response fields in the other public sport views.
do $migration$
declare
  state_def text := pg_get_functiondef('public_gameplay.read_state(text)'::regprocedure);
  command_def text := pg_get_functiondef('public_gameplay.command(text,text,jsonb,uuid)'::regprocedure);
  old_own text := $old$(select name from beta_fantasy.team_names where user_id=u)$old$;
  old_entry text := $old$'user_id',e.user_id,'revision',e.lineup_revision$old$;
  old_guard text := $old$if not exists(select 1 from beta_fantasy.team_names where user_id=u) then raise exception 'Choose a permanent team name first';end if;$old$;
begin
  if strpos(state_def,old_own)=0 or strpos(state_def,old_entry)=0 or strpos(command_def,old_guard)=0 then
    raise exception 'Review the current public entry and leaderboard projections';
  end if;
  state_def := replace(state_def,old_own,$new$(select handle from private.social_profiles where user_id=u and status in ('active','restricted'))$new$);
  execute replace(state_def,old_entry,$new$'user_id',e.user_id,'username',(
    select entrant.handle from private.social_profiles entrant
    where entrant.user_id=e.user_id and entrant.status in ('active','restricted')
    and private.social_profile_visible((select id from private.social_profiles where user_id=u),entrant.id)
  ),'revision',e.lineup_revision$new$);
  execute replace(command_def,old_guard,'');
end $migration$;
