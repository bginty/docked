-- Additional owners may use the Docked identity only in the Lounge.
create table private.lounge_official_chat_delegates (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now()
);
alter table private.lounge_official_chat_delegates enable row level security;
revoke all on private.lounge_official_chat_delegates from public, anon, authenticated, service_role, docked_app;

create or replace function private.can_speak_as_docked() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal' = 'aal2', false) and exists (
    select 1 from private.roles r
    where r.user_id = auth.uid() and r.role = 'owner' and (
      exists (select 1 from private.lounge_official_member f where f.user_id = r.user_id)
      or exists (select 1 from private.lounge_official_chat_delegates d where d.user_id = r.user_id)
    )
  )
$$;

-- The reserved fantasy team name belongs to the original designated owner.
create or replace function private.guard_docked_team_name() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if regexp_replace(lower(new.name), '[^a-z0-9]', '', 'g') in ('docked', 'dockedfantasy')
     and (new.user_id is distinct from auth.uid() or not private.can_speak_as_docked()
       or not exists (select 1 from private.lounge_official_member f where f.user_id = new.user_id)) then
    raise exception 'Docked team name reserved';
  end if;
  return new;
end $$;
