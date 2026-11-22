create table private.lounge_reports(
 id uuid primary key default gen_random_uuid(), reporter uuid not null references private.lounge_members,
 message uuid not null references private.lounge_messages, target text not null check(target in ('message','member')),
 reason text not null check(reason in ('spam','harassment','scam','privacy','other')),
 created_at timestamptz not null default now(), closed_at timestamptz, unique(reporter,message,target)
);
alter table private.lounge_reports enable row level security;
create policy own_lounge_report on private.lounge_reports for insert to docked_app with check(
 reporter=private.lounge_actor(false) and exists(select 1 from private.lounge_messages m where m.id=message)
);
grant insert(reporter,message,target,reason) on private.lounge_reports to docked_app;
create index lounge_reports_open on private.lounge_reports(created_at) where closed_at is null;

create table private.lounge_moderation(
 id uuid primary key default gen_random_uuid(),request_id uuid not null, actor uuid not null,
 report_id uuid not null references private.lounge_reports, subject uuid not null references private.lounge_members,
 decision text not null check(decision in ('dismiss','remove','warn','mute','suspend','ban','restore')),reason text not null,
 mute_minutes integer,
 created_at timestamptz not null default now(),unique(actor,request_id)
);
alter table private.lounge_moderation enable row level security;
create trigger lounge_moderation_immutable before update or delete on private.lounge_moderation for each row execute function operations.immutable();
create trigger lounge_moderation_no_truncate before truncate on private.lounge_moderation for each statement execute function operations.immutable();
alter table private.lounge_members add column banned boolean not null default false;
create or replace function private.lounge_actor(writing boolean) returns uuid language sql stable security definer set search_path='' as $$
 select m.profile_id from private.lounge_members m join private.social_profiles p on p.id=m.profile_id
 where p.user_id=auth.uid() and not m.suspended and not m.banned and p.status in ('active','restricted')
 and private.active_member_session() and private.community_feature_allowed(auth.uid(),'community_social')
 and (not writing or (p.status='active' and (m.muted_until is null or m.muted_until<=now())))
$$;
create function private.lounge_review() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.public_owner_actor();
 return jsonb_build_object('reports',(select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) from
 (select f.id,f.reason,f.target,f.created_at as created,p.display_name as member,m.body,m.id as message
 from private.lounge_reports f join private.lounge_messages m on m.id=f.message join private.social_profiles p on p.id=m.author_id
 where f.closed_at is null order by f.created_at limit 100) r),
 'history',(select coalesce(jsonb_agg(to_jsonb(e)),'[]'::jsonb) from
 (select id,report_id,actor,decision,reason,created_at from private.lounge_moderation order by created_at desc limit 100)e));
end $$;
create function private.lounge_moderate(rid uuid, key uuid, action text, explanation text, duration_minutes integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=private.public_owner_actor(); r private.lounge_reports; m private.lounge_messages; prior private.lounge_moderation; result uuid;
begin
 if key is null or action is null or action not in ('dismiss','remove','warn','mute','suspend','ban','restore') or explanation is null or length(btrim(explanation)) not between 12 and 500
 or (action='mute' and (duration_minutes is null or duration_minutes not between 1 and 43200)) then raise exception 'Invalid moderation command';end if;
 select * into strict r from private.lounge_reports where id=rid for update;
 select * into prior from private.lounge_moderation where actor=owner_id and request_id=key;
 if found then
 if (prior.report_id,prior.decision,prior.reason,prior.mute_minutes) is distinct from (rid,action,explanation,case when action='mute' then duration_minutes end) then raise exception 'Request conflict';end if;
 return prior.id;end if;
 if r.closed_at is not null and action<>'restore' then raise exception 'Report already reviewed';end if;
 select * into strict m from private.lounge_messages where id=r.message for update;
 if action='remove' then update private.lounge_messages set removed_at=coalesce(removed_at,now()) where id=m.id;
 elsif action='mute' then update private.lounge_members set muted_until=now()+make_interval(mins=>duration_minutes) where profile_id=m.author_id;
 elsif action='ban' then update private.lounge_members set banned=true where profile_id=m.author_id;
 elsif action='suspend' then update private.lounge_members set suspended=true where profile_id=m.author_id;
 elsif action='restore' then update private.lounge_members set suspended=false,banned=false,muted_until=null where profile_id=m.author_id;
 end if;
 update private.lounge_reports set closed_at=coalesce(closed_at,now()) where id=rid;
 insert into private.lounge_moderation(request_id,actor,report_id,subject,decision,reason,mute_minutes) values(key,owner_id,rid,m.author_id,action,explanation,case when action='mute' then duration_minutes end) returning id into result;
 return result;
end $$;
create function private.lounge_warning() returns text language sql stable security definer set search_path='' as $$
 select reason from private.lounge_moderation where subject=private.lounge_actor(false) and decision='warn' order by created_at desc limit 1
$$;
revoke all on function private.lounge_review(),private.lounge_moderate(uuid,uuid,text,text,integer),private.lounge_warning() from public;
grant execute on function private.lounge_review(),private.lounge_moderate(uuid,uuid,text,text,integer),private.lounge_warning() to docked_app;
