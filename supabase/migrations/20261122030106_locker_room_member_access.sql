-- Separate from signup, payments and mobile push. Empty or disabled means closed.
create table private.lounge_release (
 singleton boolean primary key check (singleton),
 members_enabled boolean not null default false
);
alter table private.lounge_release enable row level security;
revoke all on private.lounge_release from public, anon, authenticated, service_role, docked_app;
insert into private.lounge_release(singleton) values(true);

create function private.eligible_lounge_profile() returns uuid
language sql stable security definer set search_path='' as $$
 select s.id from private.social_profiles s
 join public.profiles p on p.id=s.user_id
 where s.user_id=auth.uid() and s.status in ('active','restricted')
 and exists(select from private.lounge_release where members_enabled)
 and p.country='AU' and p.age_attested and p.disabled_at is null
 and private.active_member_session() and private.public_phone_verified(s.user_id)
 and private.community_feature_allowed(s.user_id,'community_social')
$$;
revoke all on function private.eligible_lounge_profile() from public, anon, authenticated, service_role, docked_app;

create or replace function private.lounge_actor(writing boolean) returns uuid
language sql stable security definer set search_path='' as $$
 select m.profile_id from private.lounge_members m join private.social_profiles s on s.id=m.profile_id
 where m.profile_id=private.eligible_lounge_profile() and not m.banned and not m.suspended
 and (not writing or (s.status='active' and (m.muted_until is null or m.muted_until<=clock_timestamp())))
$$;

-- First eligible visit creates only the caller's moderation record. Conflicts
-- preserve admission time, moderation decisions and all existing preferences.
create function private.enter_member_lounge(writing boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare profile uuid:=private.eligible_lounge_profile();
begin
 if profile is null then return null; end if;
 if not exists(select from private.lounge_members where profile_id=profile) then
  insert into private.lounge_members(profile_id) values(profile) on conflict(profile_id) do nothing;
 end if;
 return private.lounge_actor(writing);
end $$;
revoke all on function private.enter_member_lounge(boolean) from public, anon, authenticated, service_role;
grant execute on function private.enter_member_lounge(boolean) to docked_app;
