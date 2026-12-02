-- Exact-match lookup for the server recovery flow. No phone directory is exposed.
create function private.sms_recovery_member(member_email text, mobile_digits text)
returns uuid language sql stable security definer set search_path = '' as $$
  select u.id
  from private.verified_phone_claims c
  join auth.users u on u.id = c.user_id
  where mobile_digits ~ '^614[0-9]{8}$' and c.canonical_phone = mobile_digits
    and lower(u.email) = lower(member_email) and private.public_phone_verified(u.id)
    and coalesce(u.raw_app_meta_data->>'email_ownership_verified','true') <> 'false'
    and coalesce(u.raw_app_meta_data->>'preview_invitation_confirmed','false') <> 'true'
    and not exists (select 1 from public.profiles p where p.id=u.id and p.disabled_at is not null)
$$;
revoke all on function private.sms_recovery_member(text,text) from public,anon,authenticated,service_role;
grant execute on function private.sms_recovery_member(text,text) to docked_app;
