-- Direct chats can alert at any hour. The existing worker retains its execute grant.
create or replace function private.claim_lounge_direct_push() returns table(id uuid,lease uuid,endpoint text,keys jsonb,message uuid,peer uuid)
language sql security definer set search_path='' as $$
  with due as materialized (
    select j.* from private.lounge_direct_deliveries j where j.state='pending' and j.available_at<=now()
    order by j.available_at,j.id limit 8 for update skip locked
  ), eligible as (
    select j.id from due j join private.lounge_direct_messages m on m.id=j.message
    join private.lounge_devices d on d.id=j.device and d.owner=m.recipient and d.direct_generation=j.generation
    join private.social_profiles r on r.id=m.recipient and r.status='active'
    join auth.sessions ses on ses.id=d.direct_session and ses.user_id=r.user_id and (ses.not_after is null or ses.not_after>now())
    left join private.social_notification_preferences p on p.profile_id=r.id
    left join public.notification_preferences n on n.user_id=r.user_id
    where j.attempts<4 and m.created_at>now()-interval '24 hours' and d.endpoint not like 'retired:%'
      and exists(select from private.lounge_release where members_enabled)
      and coalesce(p.social,true) and not coalesce(n.paused,false)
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
