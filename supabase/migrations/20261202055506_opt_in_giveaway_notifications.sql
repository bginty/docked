alter table private.lounge_preferences add column giveaway_opt_in_at timestamptz;
alter table private.lounge_messages add column giveaway boolean not null default false
  check (not giveaway or (important and channel='main'));
alter table private.lounge_deliveries drop constraint lounge_deliveries_category_check,
  add constraint lounge_deliveries_category_check check(category in ('reply','community','rare','giveaway'));

create or replace function private.lounge_native_reply_device(url text, op text) returns boolean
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
    if not exists(select from private.lounge_preferences where profile_id = member and (replies or giveaway_opt_in_at is not null)) then
      raise exception 'Select a Lounge alert first';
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

create function private.lounge_community_notice(request uuid,content text,giveaway_alert boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.lounge_actor(true); result uuid; prior private.lounge_messages;
begin
 perform private.public_owner_actor();
 if giveaway_alert is null or actor is null or request is null or content is null or length(trim(content)) not between 1 and 500 or not exists(
 select from private.lounge_preferences where profile_id=actor and guidelines='locker-room-v1') then raise exception 'Notice unavailable';end if;
 perform 1 from private.lounge_members where profile_id=actor for update;
 select * into prior from private.lounge_messages where author_id=actor and request_id=request;
 if found then
 if not prior.important or prior.giveaway<>giveaway_alert or prior.body<>content then raise exception 'Request conflict';end if;
 result:=prior.id;
 else
   insert into private.lounge_messages(channel,author_id,request_id,body,important,giveaway)
   values('main',actor,request,content,true,giveaway_alert) returning id into result;
 end if;
 return jsonb_build_object('id',result,'devices',(select count(*) from private.lounge_deliveries
   where message=result and category='giveaway'));
end $$;

revoke all on function private.lounge_community_notice(uuid,text,boolean) from public, anon, authenticated, service_role;
grant execute on function private.lounge_community_notice(uuid,text,boolean) to docked_app;

create or replace function private.lounge_community_notice(request uuid,content text) returns uuid
language sql security definer set search_path='' as $$
  select (private.lounge_community_notice(request,content,false)->>'id')::uuid
$$;

create or replace function private.lounge_queue_notification() returns trigger language plpgsql security definer set search_path='' as $$
declare category text;recipient uuid;
begin
 if new.giveaway then category:='giveaway';
 elsif new.important then category:='community';
 elsif new.announcement then category:='rare';
 elsif new.reply_to is not null then category:='reply';select author_id into recipient from private.lounge_messages where id=new.reply_to and removed_at is null;
 else return null;end if;
 insert into private.lounge_deliveries(device,message,category)
 select d.id,new.id,category from private.lounge_devices d join private.lounge_preferences p on p.profile_id=d.owner
 join private.lounge_members a on a.profile_id=d.owner
 where d.enabled and not a.suspended and not a.banned and d.owner<>new.author_id
 and (category='reply' and d.owner=recipient and p.replies or category='rare' and p.rare_pulls or category='community' and p.community
   or category='giveaway' and p.giveaway_opt_in_at<=new.created_at)
 and private.social_profile_visible(d.owner,new.author_id,false)
 and (select count(*) from private.lounge_deliveries j where j.device=d.id and j.created_at>now()-interval '1 hour')<6
 on conflict do nothing;
 return null;
end $$;

drop trigger lounge_native_reply_only on private.lounge_deliveries;
create trigger lounge_native_reply_only before insert on private.lounge_deliveries
  for each row when (new.category not in ('reply','giveaway'))
  execute function private.lounge_native_reply_only();

create function private.claim_lounge_notifications(include_giveaways boolean) returns table(id uuid,lease uuid,endpoint text,keys jsonb,message uuid,channel text,category text)
language sql security definer set search_path='' as $$
 with due as (
 select j.id,m.channel from private.lounge_deliveries j join private.lounge_devices d on d.id=j.device
 join private.lounge_members a on a.profile_id=d.owner join private.social_profiles p on p.id=d.owner
 join private.lounge_preferences pref on pref.profile_id=p.id join private.lounge_messages m on m.id=j.message
 join private.lounge_members author on author.profile_id=m.author_id join private.social_profiles ap on ap.id=author.profile_id
 join auth.sessions s on s.id=d.session_id and s.user_id=p.user_id
 where d.enabled and j.completed_at is null and j.available_at<=now() and j.created_at>now()-interval '1 hour' and j.tries<4
 and (s.not_after is null or s.not_after>now()) and p.status='active' and ap.status='active' and m.removed_at is null
 and not a.suspended and not a.banned and not author.suspended and not author.banned and launch_transition.identity_allowed(p.user_id)
 and launch_transition.identity_allowed(ap.user_id) and private.community_feature_allowed(p.user_id,'community_social')
 and private.social_profile_visible(p.id,m.author_id,false) and
 (j.category='reply' and pref.replies or j.category='rare' and pref.rare_pulls and exists(select from private.lounge_preferences by_author where by_author.profile_id=author.profile_id and by_author.announcement<>'off')
 or j.category='community' and pref.community
  or include_giveaways and j.category='giveaway' and m.giveaway and pref.giveaway_opt_in_at<=m.created_at)
 order by j.created_at limit 20 for update of j skip locked
 ), claimed as (update private.lounge_deliveries j set lease=gen_random_uuid(),available_at=now()+interval '2 minutes',tries=tries+1 from due where j.id=due.id
 returning j.id,j.lease,j.device,j.message,due.channel,j.category)
 select c.id,c.lease,d.endpoint,d.keys,c.message,c.channel,c.category from claimed c join private.lounge_devices d on d.id=c.device
$$;

revoke all on function private.claim_lounge_notifications(boolean) from public, anon, authenticated, service_role;
grant execute on function private.claim_lounge_notifications(boolean) to docked_lounge_push;

-- Older workers can still process their original categories during a rollout.
create or replace function private.claim_lounge_push()
returns table(id uuid,lease uuid,endpoint text,keys jsonb,message uuid,channel text)
language sql security definer set search_path='' as $$
  select j.id,j.lease,j.endpoint,j.keys,j.message,j.channel from private.claim_lounge_notifications(false) j
$$;
