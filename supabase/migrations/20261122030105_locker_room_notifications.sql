alter table private.lounge_messages add column important boolean not null default false;
-- No LOGIN or credentials are created. Provision only this worker capability at release.
create role docked_lounge_push nologin noinherit;
grant usage on schema private to docked_lounge_push;
create table private.lounge_devices(
 id uuid primary key default gen_random_uuid(),owner uuid not null references private.lounge_members,
 session_id uuid not null,endpoint text not null unique,keys jsonb not null,enabled boolean not null,
 updated_at timestamptz not null default now()
);
create table private.lounge_deliveries(
 id uuid primary key default gen_random_uuid(),device uuid not null references private.lounge_devices,
 message uuid not null references private.lounge_messages,category text not null check(category in('reply','rare','community')),
 created_at timestamptz not null default now(),available_at timestamptz not null default now(),
 lease uuid,tries integer not null default 0,completed_at timestamptz,unique(device,message,category)
);
create index lounge_delivery_due on private.lounge_deliveries(available_at) where completed_at is null;
alter table private.lounge_devices enable row level security;
alter table private.lounge_deliveries enable row level security;
revoke all on private.lounge_devices,private.lounge_deliveries from public,anon,authenticated,service_role,docked_app;

create function private.lounge_device(url text, keyset jsonb, op text) returns boolean
language plpgsql security definer set search_path='' as $$
declare member uuid:=private.lounge_actor(false); sid uuid:=(auth.jwt()->>'session_id')::uuid;
begin
 if member is null or sid is null or op not in('enable','disable','status') then raise exception 'Access denied';end if;
 if op='enable' then
 insert into private.lounge_devices(owner,session_id,endpoint,keys,enabled) values(member,sid,url,keyset,true)
 on conflict(endpoint) do update set keys=excluded.keys,session_id=excluded.session_id,enabled=true,updated_at=now()
 where lounge_devices.owner=member;
 elsif op='disable' then
 update private.lounge_devices set enabled=false,updated_at=now() where endpoint=url and owner=member;
 end if;
 return exists(select from private.lounge_devices where endpoint=url and owner=member and enabled and session_id=sid);
end $$;
create function private.lounge_queue_notification() returns trigger language plpgsql security definer set search_path='' as $$
declare category text;recipient uuid;
begin
 if new.important then category:='community';
 elsif new.announcement then category:='rare';
 elsif new.reply_to is not null then category:='reply';select author_id into recipient from private.lounge_messages where id=new.reply_to and removed_at is null;
 else return null;end if;
 insert into private.lounge_deliveries(device,message,category)
 select d.id,new.id,category from private.lounge_devices d join private.lounge_preferences p on p.profile_id=d.owner
 join private.lounge_members a on a.profile_id=d.owner
 where d.enabled and not a.suspended and not a.banned and d.owner<>new.author_id
 and (category='reply' and d.owner=recipient and p.replies or category='rare' and p.rare_pulls or category='community' and p.community)
 and private.social_profile_visible(d.owner,new.author_id,false)
 and (select count(*) from private.lounge_deliveries j where j.device=d.id and j.created_at>now()-interval '1 hour')<6
 on conflict do nothing;
 return null;
end $$;
create trigger lounge_notification after insert on private.lounge_messages for each row execute function private.lounge_queue_notification();

create function private.claim_lounge_push() returns table(id uuid,lease uuid,endpoint text,keys jsonb,message uuid,channel text)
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
 or j.category='community' and pref.community)
 order by j.created_at limit 20 for update of j skip locked
 ), claimed as (update private.lounge_deliveries j set lease=gen_random_uuid(),available_at=now()+interval '2 minutes',tries=tries+1 from due where j.id=due.id
 returning j.id,j.lease,j.device,j.message,due.channel)
 select c.id,c.lease,d.endpoint,d.keys,c.message,c.channel from claimed c join private.lounge_devices d on d.id=c.device
$$;
create function private.finish_lounge_push(job uuid,token uuid,outcome text) returns void language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
 if outcome not in('sent','expired','retry') then raise exception 'Invalid outcome';end if;
 update private.lounge_deliveries set lease=null,completed_at=case when outcome<>'retry' or tries>=4 then now() end,
 available_at=now()+interval '5 minutes' where id=job and lease=token and completed_at is null returning device into target;
 if outcome='expired' and target is not null then update private.lounge_devices set enabled=false where id=target;end if;
end $$;
revoke all on function private.lounge_device(text,jsonb,text),private.lounge_queue_notification(),private.claim_lounge_push(),private.finish_lounge_push(uuid,uuid,text) from public;
grant execute on function private.lounge_device(text,jsonb,text) to docked_app;
grant execute on function private.claim_lounge_push(),private.finish_lounge_push(uuid,uuid,text) to docked_lounge_push;
create function private.lounge_community_notice(request uuid,content text) returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.lounge_actor(true); result uuid; prior private.lounge_messages;
begin
 perform private.public_owner_actor();
 if actor is null or request is null or content is null or length(trim(content)) not between 1 and 500 or not exists(
 select from private.lounge_preferences where profile_id=actor and guidelines='locker-room-v1') then raise exception 'Notice unavailable';end if;
 perform 1 from private.lounge_members where profile_id=actor for update;
 select * into prior from private.lounge_messages where author_id=actor and request_id=request;
 if found then
 if not prior.important or prior.body<>content then raise exception 'Request conflict';end if;
 return prior.id;end if;
 insert into private.lounge_messages(channel,author_id,request_id,body,important) values('main',actor,request,content,true) returning id into result;
 return result;
end $$;
revoke all on function private.lounge_community_notice(uuid,text) from public;
grant execute on function private.lounge_community_notice(uuid,text) to docked_app;
