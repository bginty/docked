-- Private chat alerts share the Lounge device registry. Consent is per device and session.
alter table private.lounge_devices add column direct_session uuid, add column direct_generation uuid;
create index lounge_direct_devices_owner on private.lounge_devices(owner) where direct_generation is not null;

create table private.lounge_direct_deliveries (
  id uuid primary key default gen_random_uuid(),
  device uuid not null references private.lounge_devices(id) on delete cascade,
  generation uuid not null,
  message uuid not null references private.lounge_direct_messages(id) on delete cascade,
  available_at timestamptz not null default now(),
  attempts integer not null default 0,
  lease uuid,
  state text not null default 'pending' check(state in ('pending','sent','expired','failed')),
  unique(device,message)
);
create index lounge_direct_due on private.lounge_direct_deliveries(available_at,id) where state='pending';
create index lounge_direct_delivery_message on private.lounge_direct_deliveries(message);
alter table private.lounge_direct_deliveries enable row level security;
revoke all on private.lounge_direct_deliveries from public,anon,authenticated,service_role,docked_app,docked_lounge_push;

create function private.lounge_direct_device(url text,keyset jsonb,op text) returns boolean
language plpgsql security definer set search_path='' as $$
declare member uuid := private.lounge_actor(false); sid uuid := (auth.jwt()->>'session_id')::uuid;
begin
  if member is null or sid is null or op is null or op not in ('enable','disable','status')
    or url is null or length(url)>2048 or not (url like 'https://%' or url ~ '^native:apns:([0-9a-f]{2}){32,100}$'
      or (length(url) between 41 and 1035 and url ~ '^native:fcm:[A-Za-z0-9_:-]+$'))
    or not exists(select from auth.sessions s where s.user_id=auth.uid() and s.id=sid and (s.not_after is null or s.not_after>now()))
    then raise exception 'Device settings unavailable'; end if;
  if op='enable' then
    perform pg_advisory_xact_lock(hashtextextended(url,417));
    update private.lounge_devices set enabled=false, direct_generation=null, direct_session=null,
      endpoint='retired:'||id::text, updated_at=now() where endpoint=url and owner<>member;
    insert into private.lounge_devices as d(owner,session_id,endpoint,keys,enabled,direct_session,direct_generation)
      values(member,sid,url,keyset,false,sid,gen_random_uuid())
      on conflict(endpoint) do update set keys=excluded.keys, direct_session=sid,
        direct_generation=case when d.direct_session=sid then coalesce(d.direct_generation,excluded.direct_generation)
                               else excluded.direct_generation end, updated_at=now()
      where d.owner=member;
  elsif op='disable' then
    update private.lounge_devices set direct_session=null,direct_generation=null,updated_at=now()
      where owner=member and endpoint=url and direct_session=sid;
  end if;
  return exists(select from private.lounge_devices where owner=member and endpoint=url and direct_session=sid and direct_generation is not null);
end $$;

create function private.notify_lounge_direct_message() returns trigger
language plpgsql security definer set search_path='' as $$
declare inbox boolean;
begin
  select coalesce(p.in_app,true) into inbox from private.social_profiles r
    left join private.social_notification_preferences p on p.profile_id=r.id
    left join public.notification_preferences n on n.user_id=r.user_id
    where r.id=new.recipient and coalesce(p.social,true) and not coalesce(n.paused,false);
  if not found then return null; end if;
  if inbox then
    insert into private.social_notifications(recipient_id,actor_id,type,title,href,group_key,dedupe_key)
      values(new.recipient,new.sender,'reply','New direct message','/notifications?direct='||new.sender,
        'Direct messages','lounge-direct:'||new.id) on conflict(dedupe_key) do nothing;
  end if;
  insert into private.lounge_direct_deliveries(device,generation,message)
    select d.id,d.direct_generation,new.id from private.lounge_devices d
    where d.owner=new.recipient and d.direct_generation is not null and d.endpoint not like 'retired:%'
    on conflict(device,message) do nothing;
  return null;
end $$;
create trigger lounge_direct_message_alert after insert on private.lounge_direct_messages
  for each row execute function private.notify_lounge_direct_message();

-- A malformed legacy timezone must not delay other members' alerts.
create function private.lounge_direct_local_hour(zone text) returns integer
language plpgsql stable strict set search_path='' as $$
begin
  return extract(hour from now() at time zone zone)::integer;
exception when invalid_parameter_value then return null;
end $$;
revoke all on function private.lounge_direct_local_hour(text) from public,anon,authenticated,service_role,docked_app,docked_lounge_push;

-- A claim checks the current device consent, account/session, moderation and notification settings.
-- Expire ineligible rows in the same bounded batch so a blocked or expired session cannot hold the queue.
create function private.claim_lounge_direct_push() returns table(id uuid,lease uuid,endpoint text,keys jsonb,message uuid,peer uuid)
language sql security definer set search_path='' as $$
  with due as materialized (
    select j.* from private.lounge_direct_deliveries j where j.state='pending' and j.available_at<=now()
    order by j.available_at,j.id limit 8 for update skip locked
  ), eligible as (
    select j.id from due j join private.lounge_direct_messages m on m.id=j.message
    join private.lounge_devices d on d.id=j.device and d.owner=m.recipient and d.direct_generation=j.generation
    join private.social_profiles r on r.id=m.recipient and r.status='active'
    join public.profiles rp on rp.id=r.user_id
    join auth.sessions ses on ses.id=d.direct_session and ses.user_id=r.user_id and (ses.not_after is null or ses.not_after>now())
    left join private.social_notification_preferences p on p.profile_id=r.id
    left join public.notification_preferences n on n.user_id=r.user_id
    cross join lateral (select private.lounge_direct_local_hour(rp.timezone) as hour,
      coalesce(n.quiet_start,21) as start_hour, coalesce(n.quiet_end,8) as end_hour) quiet
    where j.attempts<4 and m.created_at>now()-interval '24 hours' and d.endpoint not like 'retired:%'
      and exists(select from private.lounge_release where members_enabled)
      and coalesce(p.social,true) and not coalesce(n.paused,false)
      and case when quiet.start_hour=quiet.end_hour then true when quiet.start_hour<quiet.end_hour
        then quiet.hour<quiet.start_hour or quiet.hour>=quiet.end_hour
        else quiet.hour>=quiet.end_hour and quiet.hour<quiet.start_hour end
      and private.social_profile_visible(m.sender,m.recipient,false) and private.social_profile_visible(m.recipient,m.sender,false)
      and not exists(select from private.social_mutes x where (x.actor_id,x.target_id) in ((m.sender,m.recipient),(m.recipient,m.sender)))
      and not exists(select from private.lounge_members mod where mod.profile_id in (m.sender,m.recipient) and (mod.banned or mod.suspended))
      and 2=(select count(*) from private.social_profiles s join public.profiles a on a.id=s.user_id
        where s.id in (m.sender,m.recipient) and s.status='active' and not s.is_official and a.disabled_at is null and a.age_attested
          and a.country='AU' and private.public_phone_verified(a.id) and private.community_feature_allowed(a.id,'community_social'))
  ), claimed as (
    update private.lounge_direct_deliveries j set state=case when e.id is null then 'expired' else 'pending' end,
      lease=case when e.id is not null then gen_random_uuid() end, attempts=j.attempts+1, available_at=now()+interval '2 minutes'
    from due left join eligible e on e.id=due.id where j.id=due.id returning j.*
  ) select j.id,j.lease,d.endpoint,d.keys,m.id,m.sender from claimed j
    join private.lounge_devices d on d.id=j.device join private.lounge_direct_messages m on m.id=j.message where j.lease is not null
$$;

create function private.finish_lounge_direct_push(job uuid,ticket uuid,outcome text) returns void
language plpgsql security definer set search_path='' as $$
declare done private.lounge_direct_deliveries;
begin
  if outcome is null or outcome not in ('sent','expired','retry') then raise exception 'Invalid delivery result'; end if;
  update private.lounge_direct_deliveries set lease=null,
    state=case when outcome<>'retry' then outcome when attempts>=4 then 'failed' else 'pending' end,
    available_at=now()+interval '1 minute'*attempts
    where id=job and state='pending' and lease=ticket returning * into done;
  if found and outcome='expired' then
    update private.lounge_devices set direct_session=null,direct_generation=null where id=done.device and direct_generation=done.generation;
  end if;
end $$;
revoke all on function private.lounge_direct_device(text,jsonb,text),private.notify_lounge_direct_message(),
  private.claim_lounge_direct_push(),private.finish_lounge_direct_push(uuid,uuid,text)
  from public,anon,authenticated,service_role,docked_app,docked_lounge_push;
grant execute on function private.lounge_direct_device(text,jsonb,text) to docked_app;
grant execute on function private.claim_lounge_direct_push(),private.finish_lounge_direct_push(uuid,uuid,text) to docked_lounge_push;
