-- Direct messages use social profile IDs. The private schema is not exposed through the Data API.
create function private.direct_chat_peer(peer uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select from private.social_profiles p
    join public.profiles account on account.id = p.user_id
    cross join (select private.lounge_actor(false) as id) viewer
    left join private.lounge_members mod on mod.profile_id = p.id
    where p.id = peer and viewer.id is not null and viewer.id <> p.id
      and p.status = 'active' and not p.is_official
      and not coalesce(mod.banned or mod.suspended, false)
      and account.disabled_at is null and account.age_attested and account.country = 'AU'
      and private.public_phone_verified(p.user_id)
      and private.community_feature_allowed(p.user_id,'community_social')
      and private.social_profile_visible(viewer.id,p.id,false)
      and private.social_profile_visible(p.id,viewer.id,false)
      and not exists (select from private.social_mutes m
        where (m.actor_id,m.target_id) in ((viewer.id,p.id),(p.id,viewer.id)))
  )
$$;
revoke all on function private.direct_chat_peer(uuid) from public,anon,authenticated,service_role;
grant execute on function private.direct_chat_peer(uuid) to docked_app;

create table private.lounge_direct_messages (
  id uuid primary key default gen_random_uuid(),
  sender uuid not null references private.social_profiles(id) on delete cascade,
  recipient uuid not null references private.social_profiles(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  request_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  check (sender <> recipient),
  unique(sender,request_id)
);
create index direct_messages_sent on private.lounge_direct_messages(sender,recipient,created_at desc,id desc);
create index direct_messages_received on private.lounge_direct_messages(recipient,sender,created_at desc,id desc);
alter table private.lounge_direct_messages enable row level security;
revoke all on private.lounge_direct_messages from public,anon,authenticated,service_role,docked_app;
grant select,insert(sender,recipient,body,request_id) on private.lounge_direct_messages to docked_app;
create policy direct_message_participants on private.lounge_direct_messages for select to docked_app
using ((sender = (select private.lounge_actor(false)) and private.direct_chat_peer(recipient))
    or (recipient = (select private.lounge_actor(false)) and private.direct_chat_peer(sender)));
create policy direct_message_authorship on private.lounge_direct_messages for insert to docked_app
with check (sender = (select private.lounge_actor(true)) and private.direct_chat_peer(recipient)
    and exists (select from private.lounge_preferences p where p.profile_id = sender and p.guidelines='locker-room-v1'));
