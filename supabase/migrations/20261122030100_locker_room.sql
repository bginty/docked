-- An empty admission list closes every member read and write. The runtime cannot enrol anyone.
create table private.lounge_members (
  profile_id uuid primary key references private.social_profiles(id),
  muted_until timestamptz, suspended boolean not null default false
);
alter table private.lounge_members enable row level security;
grant select on private.lounge_members to docked_app;

create function private.lounge_actor(writing boolean) returns uuid language sql stable security definer set search_path='' as $$
  select m.profile_id from private.lounge_members m join private.social_profiles p on p.id=m.profile_id
  where p.user_id=auth.uid() and not m.suspended and p.status in ('active','restricted')
    and private.active_member_session() and private.community_feature_allowed(auth.uid(),'community_social')
    and (not writing or (p.status='active' and (m.muted_until is null or m.muted_until<=now())))
$$;
revoke all on function private.lounge_actor(boolean) from public;
grant execute on function private.lounge_actor(boolean) to docked_app;
create policy lounge_self on private.lounge_members for select to docked_app using(profile_id=private.lounge_actor(false));

create table private.lounge_preferences (
  profile_id uuid primary key references private.lounge_members(profile_id),
  guidelines text not null, announcement text not null default 'anonymous' check (announcement in ('anonymous','off','named')),
  replies boolean not null default false, rare_pulls boolean not null default false, community boolean not null default false
);
alter table private.lounge_preferences enable row level security;
create policy own_lounge_preferences on private.lounge_preferences to docked_app using (profile_id=private.lounge_actor(false)) with check (profile_id=private.lounge_actor(false));
grant select,insert,update on private.lounge_preferences to docked_app;

create table private.lounge_messages (
 id uuid primary key default gen_random_uuid(), channel text not null check(channel in ('main','nfl','afl','nrl')),
 author_id uuid not null references private.lounge_members(profile_id), request_id uuid not null,
 body text not null check(char_length(body)<=500), card jsonb,
 reply_to uuid, created_at timestamptz not null default clock_timestamp(), removed_at timestamptz,
 unique(author_id,request_id), unique(channel,id), foreign key(channel,reply_to) references private.lounge_messages(channel,id),
 check(length(trim(body))>0 or card is not null)
);
create index lounge_history on private.lounge_messages(channel,created_at desc,id desc) where removed_at is null;
alter table private.lounge_messages enable row level security;
create policy lounge_visible on private.lounge_messages for select to docked_app using (
 removed_at is null and private.lounge_actor(false) is not null and private.social_profile_visible(private.lounge_actor(false),author_id,false)
);
create policy lounge_post on private.lounge_messages for insert to docked_app with check (
 author_id=private.lounge_actor(true) and exists(select 1 from private.lounge_preferences where profile_id=author_id and guidelines='locker-room-v1')
);
grant select,insert(channel,author_id,request_id,body,card,reply_to) on private.lounge_messages to docked_app;

create table private.lounge_reactions (
 message_id uuid references private.lounge_messages(id),profile_id uuid references private.lounge_members(profile_id),
 emoji text check(emoji in ('👍','🔥','🏆','👏')),primary key(message_id,profile_id,emoji)
);
alter table private.lounge_reactions enable row level security;
create policy lounge_reactions_visible on private.lounge_reactions for select to docked_app using (
 exists(select 1 from private.lounge_messages m where m.id=message_id) and private.social_profile_visible(private.lounge_actor(false),profile_id,false)
);
create policy lounge_react on private.lounge_reactions for insert to docked_app with check(profile_id=private.lounge_actor(true) and exists(select 1 from private.lounge_messages m where m.id=message_id)
 and exists(select 1 from private.lounge_preferences p where p.profile_id=private.lounge_actor(true) and p.guidelines='locker-room-v1'));
create policy lounge_unreact on private.lounge_reactions for delete to docked_app using(profile_id=private.lounge_actor(true));
grant select,insert,delete on private.lounge_reactions to docked_app;
