alter table private.lounge_preferences add column company_alerts boolean not null default true;
-- Keep members who had all conversational alerts switched off on their chosen settings.
update private.lounge_preferences set company_alerts=false where not replies and not community;
alter table private.lounge_deliveries drop constraint lounge_deliveries_category_check,
  add constraint lounge_deliveries_category_check check(category in ('reply','mention','community','rare','giveaway'));
drop trigger lounge_native_reply_only on private.lounge_deliveries;
create trigger lounge_native_reply_only before insert on private.lounge_deliveries
  for each row when (new.category='rare') execute function private.lounge_native_reply_only();

alter table private.social_notifications add column lounge_message_id uuid
  references private.lounge_messages(id) on delete cascade;
create index social_notifications_lounge_message on private.social_notifications(lounge_message_id)
  where lounge_message_id is not null;
alter table private.social_notifications drop constraint social_notifications_href_check,
  add constraint social_notifications_href_check check (
    (lounge_message_id is null and href ~ '^/(home|community|profile|notifications|edges|top-docked|membership|competitions|deals)(/|\?|$)')
    or (lounge_message_id is not null and href in (
      '/fantasy/social?channel=main&focus='||lounge_message_id,
      '/fantasy/social?channel=afl&focus='||lounge_message_id,
      '/fantasy/social?channel=nrl&focus='||lounge_message_id,
      '/fantasy/social?channel=nfl&focus='||lounge_message_id
    ))
  );

create function private.lounge_tagged_handles(content text) returns table(handle text)
language sql immutable strict set search_path='' as $$
  select lower(m[1]) from regexp_matches(content,
    '(?<![[:alnum:]_@])@([A-Za-z][A-Za-z0-9_]{2,39})(?![[:alnum:]_@])', 'g') m
  group by lower(m[1])
$$;
revoke all on function private.lounge_tagged_handles(text) from public,anon,authenticated;

create function private.lounge_member_alerts() returns trigger language plpgsql security definer set search_path='' as $$
declare company boolean := new.important and not new.giveaway;
begin
  if new.giveaway or new.announcement or (not company and strpos(new.body,'@')=0) then return null; end if;
  if not company and (select count(*) from private.lounge_tagged_handles(new.body))>5 then
    raise exception 'Mention up to five members per message';
  end if;
  with recipients as (
    select s.id, coalesce(pref.replies,true) as replies,
      coalesce(pref.company_alerts,true) as company_alerts,
      coalesce(sp.in_app,true) and coalesce(sp.social,true) and not coalesce(settings.paused,false) as optional_inbox,
      not coalesce(settings.paused,false) as push_allowed
    from private.social_profiles s
    join public.profiles account on account.id=s.user_id
    left join private.lounge_members member on member.profile_id=s.id
    left join private.lounge_preferences pref on pref.profile_id=s.id
    left join private.social_notification_preferences sp on sp.profile_id=s.id
    left join public.notification_preferences settings on settings.user_id=s.user_id
    where (company or s.handle in (select handle from private.lounge_tagged_handles(new.body)))
      and s.id<>new.author_id and s.status='active' and not s.is_official
      and account.country='AU' and account.age_attested and account.disabled_at is null
      and private.public_phone_verified(s.user_id)
      and private.community_feature_allowed(s.user_id,'community_social') and launch_transition.identity_allowed(s.user_id)
      and not coalesce(member.suspended or member.banned,false)
      and private.social_profile_visible(s.id,new.author_id,false)
      and (company or private.social_profile_visible(new.author_id,s.id,false))
      and not exists(select from private.social_mutes where actor_id=s.id and target_id=new.author_id)
  ), inbox as (
    insert into private.social_notifications(recipient_id,actor_id,type,title,href,group_key,dedupe_key,lounge_message_id)
    select r.id,new.author_id,case when company then 'system' else 'reply' end,
      case when company then 'New company announcement from Docked' else 'You were mentioned in the Lounge' end,
      '/fantasy/social?channel='||new.channel||'&focus='||new.id,
      case when company then 'Company announcements' else 'Lounge mentions' end,
      'lounge:'||new.id||':'||r.id,new.id
    from recipients r where company or (r.replies and r.optional_inbox and
      (select count(*) from private.social_notifications n where n.recipient_id=r.id
       and n.lounge_message_id is not null and n.created_at>now()-interval '1 day')<30)
    on conflict(dedupe_key) do nothing
  )
  insert into private.lounge_deliveries(device,message,category)
  select d.id,new.id,case when company then 'community' else 'mention' end
  from recipients r join private.lounge_devices d on d.owner=r.id and d.enabled
  where (company and r.company_alerts or not company and r.replies)
    and r.push_allowed
    and not exists(select from private.lounge_messages parent where parent.id=new.reply_to and parent.author_id=r.id and parent.removed_at is null)
    and (company or (select count(*) from private.lounge_deliveries j where j.device=d.id and j.created_at>now()-interval '1 hour')<6)
  on conflict(device,message,category) do nothing;
  return null;
end $$;
revoke all on function private.lounge_member_alerts() from public,anon,authenticated;
create trigger lounge_member_alerts after insert on private.lounge_messages
  for each row when (new.important or strpos(new.body,'@')>0) execute function private.lounge_member_alerts();

create function private.lounge_remove_member_alerts() returns trigger language plpgsql security definer set search_path='' as $$
begin
  delete from private.social_notifications where lounge_message_id=new.id;
  return null;
end $$;
revoke all on function private.lounge_remove_member_alerts() from public,anon,authenticated;
create trigger lounge_remove_member_alerts after update of removed_at on private.lounge_messages
  for each row when (old.removed_at is null and new.removed_at is not null) execute function private.lounge_remove_member_alerts();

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
    if not exists(select from private.lounge_preferences where profile_id = member and (replies or company_alerts or giveaway_opt_in_at is not null)) then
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

create or replace function private.lounge_community_notice(request uuid,content text,giveaway_alert boolean) returns jsonb language plpgsql security definer set search_path='' as $$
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
 return jsonb_build_object('id',result,'members',(select count(*) from private.social_notifications where lounge_message_id=result), 'devices',(select count(*) from private.lounge_deliveries
   where message=result and category=case when giveaway_alert then 'giveaway' else 'community' end));
end $$;

create or replace function private.lounge_queue_notification() returns trigger language plpgsql security definer set search_path='' as $$
declare category text;recipient uuid;
begin
 if new.giveaway then category:='giveaway';
 elsif new.important then return null;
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

create or replace function private.claim_lounge_notifications(include_giveaways boolean) returns table(id uuid,lease uuid,endpoint text,keys jsonb,message uuid,channel text,category text)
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
 and private.social_profile_visible(p.id,m.author_id,false)
 and (j.category not in ('mention','community') or (not exists(select from private.social_mutes where actor_id=p.id and target_id=m.author_id) and not exists(select from public.notification_preferences where user_id=p.user_id and paused))) and
 (j.category in ('reply','mention') and pref.replies or j.category='rare' and pref.rare_pulls and exists(select from private.lounge_preferences by_author where by_author.profile_id=author.profile_id and by_author.announcement<>'off')
 or j.category='community' and m.important and not m.giveaway and pref.company_alerts
  or include_giveaways and j.category='giveaway' and m.giveaway and pref.giveaway_opt_in_at<=m.created_at)
 order by j.created_at limit 20 for update of j skip locked
 ), claimed as (update private.lounge_deliveries j set lease=gen_random_uuid(),available_at=now()+interval '2 minutes',tries=tries+1 from due where j.id=due.id
 returning j.id,j.lease,j.device,j.message,due.channel,j.category)
 select c.id,c.lease,d.endpoint,d.keys,c.message,c.channel,c.category from claimed c join private.lounge_devices d on d.id=c.device
$$;
