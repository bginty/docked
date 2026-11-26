-- A narrow Owner projection includes registrations that have not finished onboarding.
create function private.owner_member_directory(
  p_query text, p_before timestamptz default null, p_before_id uuid default null
) returns table(member_id uuid, display_name text, handle text, joined text, account_status text, has_profile boolean)
language plpgsql stable security definer set search_path='' set statement_timeout='4s' as $$
begin
  perform private.public_owner_actor();
  if p_query is null or length(p_query)>120 or (p_before is null)<>(p_before_id is null) then
    raise exception 'Invalid directory filter';
  end if;
  return query
    select u.id, nullif(s.display_name,''), s.handle::text,
      to_char(u.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      case when p.disabled_at is not null or r.restricted_at is not null or u.banned_until>now() then 'Restricted'
           when p.id is null then 'Setup incomplete' else 'Registered' end,
      p.id is not null
    from auth.users u
    left join public.profiles p on p.id=u.id
    left join private.social_profiles s on s.user_id=u.id
    left join private.owner_customer_restrictions r on r.user_id=u.id
    where u.deleted_at is null and not coalesce(u.is_anonymous,false)
      and launch_transition.identity_allowed(u.id)
      and (p_before is null or (u.created_at,u.id)<(p_before,p_before_id))
      and (btrim(p_query)='' or strpos(lower(concat_ws(' ',s.display_name,s.handle,u.id)),lower(btrim(p_query)))>0)
    order by u.created_at desc,u.id desc limit 21;
end $$;
revoke all on function private.owner_member_directory(text,timestamptz,uuid) from public,anon,authenticated,service_role,docked_beta_app;
grant execute on function private.owner_member_directory(text,timestamptz,uuid) to docked_app;
