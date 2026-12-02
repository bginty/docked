-- One account can speak under the existing Docked identity. Membership and
-- moderation records continue to identify the member who actually acted.
create table private.lounge_official_member (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null unique references auth.users(id) on delete cascade
);
revoke all on private.lounge_official_member from public, anon, authenticated, service_role, docked_app;
alter table private.lounge_official_member enable row level security;

create function private.can_speak_as_docked() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal' = 'aal2', false) and exists (
    select 1 from private.lounge_official_member f
    join private.roles r on r.user_id = f.user_id and r.role = 'owner'
    where f.user_id = auth.uid()
  )
$$;
revoke all on function private.can_speak_as_docked() from public, anon, authenticated, service_role;
grant execute on function private.can_speak_as_docked() to docked_app;

-- Fantasy profiles can also display the member's permanent team name.
create function private.guard_docked_team_name() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if regexp_replace(lower(new.name), '[^a-z0-9]', '', 'g') in ('docked', 'dockedfantasy')
     and (new.user_id is distinct from auth.uid() or not private.can_speak_as_docked()) then
    raise exception 'Docked team name reserved';
  end if;
  return new;
end $$;
revoke all on function private.guard_docked_team_name() from public, anon, authenticated, service_role, docked_app;
create trigger reserved_docked_team_name before insert or update of name, user_id
  on beta_fantasy.team_names for each row execute function private.guard_docked_team_name();

alter table private.lounge_messages add column as_docked boolean not null default false;
alter table private.lounge_reactions add column as_docked boolean not null default false;
grant insert(as_docked) on private.lounge_messages to docked_app;
create policy lounge_official_post on private.lounge_messages as restrictive
  for insert to docked_app with check (not as_docked or (select private.can_speak_as_docked()));
create policy lounge_official_reaction on private.lounge_reactions as restrictive
  for insert to docked_app with check (not as_docked or (select private.can_speak_as_docked()));
create policy lounge_official_unreact on private.lounge_reactions as restrictive
  for delete to docked_app using (not as_docked or (select private.can_speak_as_docked()));
