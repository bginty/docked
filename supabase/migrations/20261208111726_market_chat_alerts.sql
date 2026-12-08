-- Separate chat consent on the existing device. An offer-only device stays offer-only.
alter table private.market_offer_devices add column chat_generation uuid;
create index market_chat_devices_owner on private.market_offer_devices(owner_id) where chat_generation is not null;
alter table private.market_offer_deliveries add column chat boolean not null default false;

create or replace function private.market_offer_device(url text,keyset jsonb,op text) returns boolean
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); sid uuid:=(auth.jwt()->>'session_id')::uuid;
  chat boolean:=op in ('chat-status','chat-enable','chat-disable');
begin
  if uid is null or sid is null or not exists(select from auth.sessions s where s.id=sid and s.user_id=uid and (s.not_after is null or s.not_after>now()))
    or not private.active_member_session() or op is null or op not in ('status','enable','disable','chat-status','chat-enable','chat-disable')
    or url is null or length(url)>2048 or not (url like 'https://%' or url ~ '^native:(fcm|apns):[A-Za-z0-9_:-]+$') then
    raise exception 'Trade device unavailable';
  end if;
  if op in ('enable','chat-enable') then
    insert into private.market_offer_devices as d(owner_id,session_id,endpoint,keys,enabled,chat_generation)
      values(uid,sid,url,keyset,not chat,case when chat then gen_random_uuid() end)
    on conflict(endpoint) do update set owner_id=uid,session_id=sid,keys=excluded.keys,
      enabled=not chat or (d.owner_id=uid and d.session_id=sid and d.enabled),
      generation=case when d.owner_id=uid and d.session_id=sid and d.enabled then d.generation else gen_random_uuid() end,
      chat_generation=case when d.owner_id=uid and d.session_id=sid then coalesce(d.chat_generation,excluded.chat_generation) else excluded.chat_generation end;
  elsif op='chat-disable' then
    update private.market_offer_devices set chat_generation=null where endpoint=url and owner_id=uid and session_id=sid;
  elsif op='disable' then
    update private.market_offer_devices set enabled=false where endpoint=url and owner_id=uid and session_id=sid;
  end if;
  return exists(select from private.market_offer_devices d where d.endpoint=url and d.owner_id=uid and d.session_id=sid
    and case when chat then d.chat_generation is not null else d.enabled end);
end $$;

create function private.notify_market_chat() returns trigger language plpgsql security definer set search_path='' as $$
declare recipient uuid; recipient_profile uuid; sender_profile uuid; inbox boolean;
begin
  select r.user_id,r.id,a.id,coalesce(p.in_app,true) and coalesce(p.social,true)
    into recipient,recipient_profile,sender_profile,inbox
    from commercial_billing.market_conversations c
    join private.social_profiles a on a.user_id=new.author and a.status='active'
    join private.social_profiles r on r.user_id=case when new.author=c.buyer then c.seller else c.buyer end and r.status='active'
    left join private.social_notification_preferences p on p.profile_id=r.id
    left join public.notification_preferences prefs on prefs.user_id=r.user_id
    where c.id=new.room and new.author in(c.buyer,c.seller) and not coalesce(prefs.paused,false)
      and commercial_billing.chat_pair(c.buyer,c.seller,true)
      and not exists(select from private.social_mutes where actor_id=r.id and target_id=a.id);
  if recipient is null then return null; end if;
  if inbox then
    insert into private.social_notifications(recipient_id,actor_id,type,title,href,group_key,dedupe_key)
      values(recipient_profile,sender_profile,'reply','New message about a card','/notifications?trade='||new.room,'Trade messages','market-chat:'||new.id)
      on conflict(dedupe_key) do nothing;
  end if;
  insert into private.market_offer_deliveries(device,generation,message,chat)
    select d.id,d.chat_generation,new.id,true from private.market_offer_devices d where d.owner_id=recipient and d.chat_generation is not null
    on conflict(device,message) do nothing;
  return null;
end $$;
revoke all on function private.notify_market_chat() from public,anon,authenticated;
create trigger notify_market_chat after insert on commercial_billing.market_messages
  for each row when (new.kind='message' and new.suggested_price is null) execute function private.notify_market_chat();

-- Keep the old worker restricted to offers during deployment and rollback.
create function private.claim_market_alerts(include_chat boolean) returns table(id uuid,lease uuid,endpoint text,keys jsonb,message uuid,room uuid,chat boolean)
language sql security definer set search_path='' as $$
  with stale as (
    select j.id from private.market_offer_deliveries j join commercial_billing.market_messages m on m.id=j.message
    join private.market_offer_devices d on d.id=j.device
    where (include_chat or not j.chat) and j.state='pending' and j.available_at<=now()
      and (m.created_at<=now()-interval '24 hours' or j.attempts>=4 or
        case when j.chat then d.chat_generation is distinct from j.generation else not d.enabled or d.generation<>j.generation end)
    order by j.available_at,j.id limit 32 for update of j skip locked
  ), expired as (
    update private.market_offer_deliveries j set state='expired',lease=null from stale where j.id=stale.id
  ), due as (
    select j.id from private.market_offer_deliveries j join private.market_offer_devices d on d.id=j.device
    join auth.sessions ses on ses.id=d.session_id and ses.user_id=d.owner_id and (ses.not_after is null or ses.not_after>now())
    join commercial_billing.market_messages m on m.id=j.message join commercial_billing.market_conversations c on c.id=m.room
    join commercial_billing.listings l on l.id=c.listing and l.state='OPEN'
    join private.social_profiles a on a.user_id=m.author and a.status='active'
    join private.social_profiles r on r.user_id=d.owner_id and r.status='active'
    where (include_chat or not j.chat) and j.state='pending' and j.available_at<=now() and j.attempts<4 and m.created_at>now()-interval '24 hours'
      and case when j.chat then d.chat_generation=j.generation else d.enabled and d.generation=j.generation end
      and d.owner_id=case when m.author=c.seller then c.buyer when m.author=c.buyer then c.seller end
      and not exists(select from private.social_blocks b where (b.actor_id,b.target_id) in ((a.id,r.id),(r.id,a.id)))
      and not exists(select from private.lounge_members b where b.profile_id in (a.id,r.id) and (b.banned or b.suspended))
      and (not j.chat or (not exists(select from private.social_mutes where actor_id=r.id and target_id=a.id)
        and not exists(select from public.notification_preferences where user_id=r.user_id and paused)))
      and (m.kind<>'price' or (l.revision=m.revision and not exists(select from commercial_billing.market_messages n where n.room=m.room and n.kind in ('price','withdraw') and (n.created_at,n.id)>(m.created_at,m.id))))
    order by j.available_at,j.id limit 8 for update of j skip locked
  ), claimed as (
    update private.market_offer_deliveries j set attempts=attempts+1,lease=gen_random_uuid(),available_at=now()+interval '2 minutes'
    from due where due.id=j.id returning j.*
  ) select j.id,j.lease,d.endpoint,d.keys,m.id,m.room,j.chat from claimed j
    join private.market_offer_devices d on d.id=j.device join commercial_billing.market_messages m on m.id=j.message
$$;
revoke all on function private.claim_market_alerts(boolean) from public,anon,authenticated,service_role,docked_app,docked_commercial_app;
grant execute on function private.claim_market_alerts(boolean) to docked_lounge_push;
create or replace function private.claim_market_offer_push() returns table(id uuid,lease uuid,endpoint text,keys jsonb,message uuid,room uuid)
language sql security definer set search_path='' as $$
  select j.id,j.lease,j.endpoint,j.keys,j.message,j.room from private.claim_market_alerts(false) j
$$;

create or replace function private.finish_market_offer_push(job uuid,ticket uuid,outcome text) returns void
language plpgsql security definer set search_path='' as $$
declare done private.market_offer_deliveries;
begin
  if outcome not in ('sent','expired','retry') or outcome is null then raise exception 'Invalid push result'; end if;
  update private.market_offer_deliveries set lease=null,
    state=case when outcome<>'retry' then outcome when attempts>=4 then 'failed' else 'pending' end,
    available_at=now()+interval '1 minute'*attempts
    where id=job and state='pending' and lease=ticket returning * into done;
  if found and outcome='expired' then
    if done.chat then
      update private.market_offer_devices set chat_generation=null where id=done.device and chat_generation=done.generation;
    else
      update private.market_offer_devices set enabled=false where id=done.device and generation=done.generation;
    end if;
  end if;
end $$;
