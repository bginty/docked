-- Distinguish an entered lineup (including an empty one) from a suggested private draft.
create function private.gridiron_has_saved_team(yr integer, wk integer, fmt text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public_gameplay.gridiron_entries e
    where e.season = yr and e.week = wk and e.mode = fmt
      and e.member = public_gameplay.identity()
  );
$$;
revoke all on function private.gridiron_has_saved_team(integer,integer,text)
  from public, anon, authenticated, service_role, docked_commercial_app, docked_beta_app;
grant execute on function private.gridiron_has_saved_team(integer,integer,text) to docked_app;
