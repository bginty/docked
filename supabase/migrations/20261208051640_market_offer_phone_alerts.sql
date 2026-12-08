-- A price suggestion is a distinct user action from an ordinary private message.
alter table commercial_billing.market_messages add column suggested_price integer
  check (suggested_price is null or (kind='message' and suggested_price between 1 and 1000000000));
grant insert(suggested_price) on commercial_billing.market_messages to docked_commercial_app;

-- Offer consent is per member and device, independently of Lounge or sale alerts.
create table private.market_offer_devices(
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users on delete cascade,
  session_id uuid not null, endpoint text not null unique, keys jsonb not null, enabled boolean not null,
  generation uuid not null default gen_random_uuid()
);
create index market_offer_devices_owner on private.market_offer_devices(owner_id) where enabled;
create table private.market_offer_deliveries(
  id uuid primary key default gen_random_uuid(),
  device uuid not null references private.market_offer_devices on delete cascade, generation uuid not null,
  message uuid not null references commercial_billing.market_messages on delete cascade,
  state text not null default 'pending' check(state in ('pending','sent','expired','failed')),
  attempts integer not null default 0, available_at timestamptz not null default now(), lease uuid,
  unique(device,message)
);
create index market_offer_push_due on private.market_offer_deliveries(available_at) where state='pending';
alter table private.market_offer_devices enable row level security;
alter table private.market_offer_deliveries enable row level security;
revoke all on private.market_offer_devices,private.market_offer_deliveries from public,anon,authenticated,service_role,docked_app,docked_commercial_app,docked_lounge_push;

create function private.market_offer_device(url text,keyset jsonb,op text) returns boolean
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); sid uuid:=(auth.jwt()->>'session_id')::uuid;
begin
  if uid is null or sid is null or not exists(select from auth.sessions s where s.id=sid and s.user_id=uid and (s.not_after is null or s.not_after>now())) or
     not private.active_member_session() or op is null or op not in ('status','enable','disable') or
     url is null or length(url)>2048 or not (url like 'https://%' or url ~ '^native:(fcm|apns):[A-Za-z0-9_:-]+$') then
    raise exception 'Offer device unavailable';
  end if;
  if op='enable' then
    insert into private.market_offer_devices as d(owner_id,session_id,endpoint,keys,enabled)
    values(uid,sid,url,keyset,true)
    on conflict(endpoint) do update set owner_id=uid,session_id=sid,keys=excluded.keys,enabled=true,
      generation=case when d.enabled and d.owner_id=uid and d.session_id=sid then d.generation else gen_random_uuid() end;
  elsif op='disable' then
    update private.market_offer_devices set enabled=false where endpoint=url and owner_id=uid;
  end if;
  return exists(select from private.market_offer_devices where endpoint=url and owner_id=uid and session_id=sid and enabled);
end $$;

create function private.enqueue_market_offer_push() returns trigger language plpgsql security definer set search_path='' as $$
declare recipient uuid;
begin
  select case when new.suggested_price is not null and new.author=c.buyer and l.price>new.suggested_price then c.seller
              when new.kind='price' and new.author=c.seller then c.buyer end into recipient
    from commercial_billing.market_conversations c join commercial_billing.listings l on l.id=c.listing
    where c.id=new.room and l.state='OPEN';
  insert into private.market_offer_deliveries(device,generation,message)
    select d.id,d.generation,new.id from private.market_offer_devices d where d.owner_id=recipient and d.enabled
    on conflict(device,message) do nothing;
  return new;
end $$;
create trigger notify_market_offer after insert on commercial_billing.market_messages
  for each row when (new.kind='price' or new.suggested_price is not null) execute function private.enqueue_market_offer_push();

create function private.claim_market_offer_push() returns table(id uuid,lease uuid,endpoint text,keys jsonb,message uuid,room uuid)
language sql security definer set search_path='' as $$
  with stale as (
    select j.id from private.market_offer_deliveries j
    join commercial_billing.market_messages m on m.id=j.message
    join private.market_offer_devices d on d.id=j.device
    where j.state='pending' and j.available_at<=now()
      and (m.created_at<=now()-interval '24 hours' or j.attempts>=4 or not d.enabled or d.generation<>j.generation)
    order by j.available_at,j.id limit 32 for update of j skip locked
  ), expired as (
    update private.market_offer_deliveries j set state='expired',lease=null from stale where j.id=stale.id
  ), due as (
    select j.id from private.market_offer_deliveries j join private.market_offer_devices d on j.device=d.id and d.enabled and d.generation=j.generation
    join auth.sessions ses on ses.id=d.session_id and ses.user_id=d.owner_id and (ses.not_after is null or ses.not_after>now())
    join commercial_billing.market_messages m on m.id=j.message
    join commercial_billing.market_conversations c on c.id=m.room
    join commercial_billing.listings l on l.id=c.listing and l.state='OPEN'
    join private.social_profiles a on a.user_id=m.author and a.status='active'
    join private.social_profiles r on r.user_id=d.owner_id and r.status='active'
    where j.state='pending' and j.available_at<=now() and j.attempts<4 and m.created_at>now()-interval '24 hours'
      and d.owner_id=case when m.kind='price' then c.buyer else c.seller end
      and not exists(select from private.social_blocks b where (b.actor_id,b.target_id) in ((a.id,r.id),(r.id,a.id)))
      and not exists(select from private.lounge_members b where b.profile_id in (a.id,r.id) and (b.banned or b.suspended))
      and (m.kind<>'price' or (l.revision=m.revision and not exists(select from commercial_billing.market_messages n where n.room=m.room and n.kind in ('price','withdraw') and (n.created_at,n.id)>(m.created_at,m.id))))
    order by j.available_at,j.id limit 8 for update of j skip locked
  ), claimed as (
    update private.market_offer_deliveries j set attempts=attempts+1,lease=gen_random_uuid(),available_at=now()+interval '2 minutes'
    from due where due.id=j.id returning j.*
  ) select j.id,j.lease,d.endpoint,d.keys,m.id,m.room from claimed j
    join private.market_offer_devices d on d.id=j.device join commercial_billing.market_messages m on m.id=j.message
$$;
create function private.finish_market_offer_push(job uuid,ticket uuid,outcome text) returns void
language plpgsql security definer set search_path='' as $$
declare done private.market_offer_deliveries;
begin
  if outcome not in ('sent','expired','retry') or outcome is null then raise exception 'Invalid push result'; end if;
  update private.market_offer_deliveries set lease=null,
    state=case when outcome<>'retry' then outcome when attempts>=4 then 'failed' else 'pending' end,
    available_at=now()+interval '1 minute'*attempts
    where id=job and state='pending' and lease=ticket returning * into done;
  if found and outcome='expired' then
    update private.market_offer_devices set enabled=false where id=done.device and generation=done.generation;
  end if;
end $$;
revoke all on function private.market_offer_device(text,jsonb,text),private.enqueue_market_offer_push(),
  private.claim_market_offer_push(),private.finish_market_offer_push(uuid,uuid,text)
  from public,anon,authenticated,service_role,docked_app,docked_commercial_app,docked_lounge_push;
grant execute on function private.market_offer_device(text,jsonb,text) to docked_app;
grant execute on function private.claim_market_offer_push(),private.finish_market_offer_push(uuid,uuid,text) to docked_lounge_push;
