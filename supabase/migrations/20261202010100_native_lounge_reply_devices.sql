create function private.lounge_native_reply_device(url text, op text) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  member uuid := private.lounge_actor(false);
  sid uuid := (auth.jwt()->>'session_id')::uuid;
begin
  if member is null or sid is null or op is null or url is null or op not in ('enable','disable','status')
     or not (url ~ '^native:apns:([0-9a-f]{2}){32,100}$' or
             (pg_catalog.length(url) between 41 and 1035 and url ~ '^native:fcm:[A-Za-z0-9_:-]+$')) then
    raise exception 'Invalid device request';
  end if;
  if op = 'enable' then
    if not exists(select from private.lounge_preferences where profile_id = member and replies) then
      raise exception 'Enable reply alerts first';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(url, 417));
    -- Keep earlier deliveries attached to the disabled registration. A new owner
    -- receives a separate row and cannot inherit the former member's reply queue.
    update private.lounge_devices set enabled=false, endpoint='retired:' || id::text, updated_at=now()
      where endpoint=url and owner<>member;
    insert into private.lounge_devices(owner,session_id,endpoint,keys,enabled)
      values(member,sid,url,'{}'::jsonb,true)
      on conflict(endpoint) do update set session_id=excluded.session_id, enabled=true, updated_at=now()
      where lounge_devices.owner=member;
  elsif op = 'disable' then
    update private.lounge_devices set enabled=false,updated_at=now() where owner=member and endpoint=url;
  end if;
  return exists(select from private.lounge_devices where endpoint=url and owner=member and session_id=sid and enabled);
end;
$$;
revoke all on function private.lounge_native_reply_device(text,text) from public;
grant execute on function private.lounge_native_reply_device(text,text) to docked_app;

create function private.lounge_native_reply_only() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select from private.lounge_devices where id=new.device and endpoint like 'native:%') then
    return null;
  end if;
  return new;
end;
$$;
revoke all on function private.lounge_native_reply_only() from public;
create trigger lounge_native_reply_only before insert on private.lounge_deliveries
for each row when (new.category <> 'reply') execute function private.lounge_native_reply_only();
