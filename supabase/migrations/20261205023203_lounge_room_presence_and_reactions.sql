alter table private.lounge_reactions drop constraint lounge_reactions_emoji_check,
  add constraint lounge_reactions_emoji_check
  check (emoji in ('👍','🔥','🏆','👏','❤️','😂','⭐','🤯','🙌','👀','💪','🎉')) not valid;
alter table private.lounge_reactions validate constraint lounge_reactions_emoji_check;

-- Keep only the last visit per member. A silent tab ages out of the online list.
create table private.lounge_presence (
  profile_id uuid primary key references private.lounge_members(profile_id) on delete cascade,
  channel text check (channel in ('main', 'nfl', 'afl', 'nrl')),
  seen_at timestamptz not null default now()
);
create index lounge_presence_recent on private.lounge_presence (seen_at desc);
alter table private.lounge_presence enable row level security;
grant select, insert(profile_id, channel), update(channel, seen_at) on private.lounge_presence to docked_app;
create policy lounge_presence_visible on private.lounge_presence for select to docked_app using (
  (select private.lounge_actor(false)) is not null and (
    profile_id = (select private.lounge_actor(false)) or (
      seen_at > now() - interval '90 seconds' and
      private.social_profile_visible((select private.lounge_actor(false)), profile_id, false)
    )
  )
);
create policy lounge_presence_insert on private.lounge_presence for insert to docked_app
  with check (profile_id = (select private.lounge_actor(false)));
create policy lounge_presence_update on private.lounge_presence for update to docked_app
  using (profile_id = (select private.lounge_actor(false)))
  with check (profile_id = (select private.lounge_actor(false)));
