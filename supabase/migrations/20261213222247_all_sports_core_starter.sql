-- One lifetime starter entitlement, including previous single-sport recipients.
-- Preserve the existing receipt keys 1..3 regardless of their original sport.
alter table commercial_billing.core_rewards drop constraint starter_core_nine,
  add constraint starter_core_nine check (origin <> 'starter' or (card_count=9 and (
    claim_key in ('starter:1','starter:2','starter:3') or
    (sport='afl' and claim_key in ('starter:4','starter:5')) or
    (sport='nrl' and claim_key in ('starter:6','starter:7','starter:8','starter:9','starter:10')) or
    (sport='nfl' and claim_key in ('starter:11','starter:12','starter:13','starter:14','starter:15'))
  )));

-- Keep the position guarantees, rights checks and nine-card owner draw intact.
do $migration$
declare
  body text:=pg_get_functiondef('commercial_billing.core_nine_sources(text,boolean)'::regprocedure);
  prior text:='case when starter then 27 else 9 end';
begin
  if strpos(body,prior)=0 then raise exception 'Unexpected Core source policy'; end if;
  execute replace(body,prior,'case when starter then 45 else 9 end');
end $migration$;

-- The sign-up profile and the reward may arrive in either order. Only announce
-- ready packs after all fifteen receipts exist, with one inbox entry per member.
create function commercial_billing.notify_core_starter(m uuid) returns void
language sql security definer set search_path='' as $$
  insert into private.social_notifications(recipient_id,type,title,href,group_key,dedupe_key)
    select s.id,'account','Your 15 free Core 9-card packs are ready. Open 5 in each sport in My Packs.',
      '/profile/core-starter','Core starter packs','core-welcome:'||m
    from private.social_profiles s where s.user_id=m and exists (
      select 1 from commercial_billing.core_rewards where member_id=m and origin='starter' and claim_key='starter:15'
    )
    on conflict (dedupe_key) do update set title=excluded.title,href=excluded.href
    where social_notifications.recipient_id=excluded.recipient_id and social_notifications.title<>excluded.title
$$;
revoke all on function commercial_billing.notify_core_starter(uuid)
  from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;

create or replace function private.welcome_core_starter() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform commercial_billing.notify_core_starter(new.user_id);
  return null;
end $$;

-- Accept a legacy sport for clients already in the shop. It never changes which
-- packs are granted. The account lock protects simultaneous setup and shop retries.
create or replace function commercial_billing.claim_core_starter(m uuid,league text) returns text
language plpgsql security definer set search_path='' as $$
declare
  chosen uuid[];
  product jsonb;
  issued uuid;
  prior text;
  sport_key text;
  idx integer:=0;
begin
  if league is null or league not in ('all','afl','nrl','nfl') or commercial_billing.reward_member(m) is not true
    then raise exception 'Reward eligibility required'; end if;
  perform commercial_billing.lock_control();
  insert into commercial_billing.accounts(member_id) values(m) on conflict do nothing;
  perform 1 from commercial_billing.accounts where member_id=m for update;
  select case when bool_or(claim_key='starter:15') then league else min(sport) end into prior
    from commercial_billing.core_rewards where member_id=m and origin='starter';
  if prior is not null then return prior; end if;
  if commercial_billing.core_starter_available(m) is not true then raise exception 'Starter unavailable'; end if;

  -- A single transaction across sports. Failure of any allocation rolls back
  -- every receipt, ownership event, serial, pack and audit entry in the bundle.
  foreach sport_key in array array['afl','nrl','nfl'] loop
    chosen:=commercial_billing.core_nine_sources(sport_key,true);
    product:=jsonb_build_object('id','starter-core-9','configurationHash','starter-core-v2','sport',sport_key,
      'type','CORE','name','Starter Core 9 Pack','cards',9,'priceCredits',0,'origin','starter');
    for i in 1..5 loop
      idx:=idx+1;
      issued:=commercial_billing.allocate_core_nine(m,product,chosen[(9*i-8):(9*i)],null,idx);
      insert into commercial_billing.audit(actor,action,reference,details)
        values(m::text,'core-reward-issued',issued::text,jsonb_build_object('origin','starter','count',9,'sport',sport_key));
    end loop;
  end loop;
  perform commercial_billing.notify_core_starter(m);
  return league;
end $$;
