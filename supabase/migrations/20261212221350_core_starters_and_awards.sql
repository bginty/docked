-- Core nines use existing free-pack custody, rights and serial checks. The starter
-- window is closed until a separate rollout sets the start and approval expiry.
alter table commercial_billing.control add column core_starter_from timestamptz;
alter table commercial_billing.core_rewards drop constraint core_rewards_origin_check,
  add constraint core_rewards_origin_check check (origin in ('daily','referral','weekly','starter')),
  add constraint starter_core_nine check (origin <> 'starter' or
    (card_count=9 and claim_key in ('starter:1','starter:2','starter:3')));

-- Extend only the validated owner line type and approval scope. Keep the installed
-- MFA, actor, recipient, idempotency, limits and finite-edition checks intact.
do $migration$
declare
  body text := pg_get_functiondef('commercial_billing.create_pack_award(uuid,jsonb,text,jsonb,text,text)'::regprocedure);
  line text := $old$coalesce(item->>'family','') not in('STANDARD','PREMIUM')$old$;
  branch text := 'elsif p.friend_claim is not null then';
begin
  if strpos(body,line)=0 then raise exception 'Unexpected owner award policy'; end if;
  execute replace(body,line,$new$(coalesce(item->>'family','') not in('STANDARD','PREMIUM')
     and not (item->>'family' is not distinct from 'CORE' and item->>'size' is not distinct from '9'))$new$);
  body:=pg_get_functiondef('commercial_billing.card_guard()'::regprocedure);
  if strpos(body,branch)=0 then raise exception 'Unexpected card guard'; end if;
  execute replace(body,branch,$new$elsif p.core_reward_id=p.id and p.product->>'origin'='starter' and d.rarity='CORE' then
    expiry_key:='coreStarterValidUntil';
  elsif p.friend_claim is not null then$new$);
end $migration$;

-- Existing pack_award_pack_guard binds award_id, index, product, member and
-- issuing transaction. A Core award cannot contain any finite-rarity card.
create or replace function commercial_billing.core_reward_card_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if (select rarity='CORE' from commercial_billing.definitions where id=new.definition)
    is distinct from (select core_reward_id is not null or
      (award_id is not null and product->>'type'='CORE' and product->>'cards'='9')
      from commercial_billing.packs where id=new.pack)
  then raise exception 'Core cards require Core reward packs'; end if;
  return new;
end $$;

-- Internal only. The two callers below own the entitlement and the choice of
-- players. No client-supplied card IDs, no wallet spend and no finite draws.
create function commercial_billing.allocate_core_nine(
  recipient uuid, product jsonb, sources uuid[], award uuid, idx integer
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  pack_id uuid:=gen_random_uuid();
  source commercial_billing.definitions;
  core commercial_billing.definitions;
  evidence jsonb;
  card_id uuid;
  slot_index integer:=0;
  league text:=product->>'sport';
  ctl commercial_billing.control;
begin
  select * into strict ctl from commercial_billing.lock_control();
  if not ctl.issuance_enabled then raise exception 'Card issuance is paused'; end if;
  if cardinality(sources) is distinct from 9 then raise exception 'Insufficient eligible Core players'; end if;
  select jsonb_agg(jsonb_build_object('rarity','CORE','sourceDefinition',id) order by id)
    into evidence from unnest(sources) as players(id);
  if award is null then
    insert into commercial_billing.core_rewards(id,member_id,origin,claim_key,sport,card_count)
      values(pack_id,recipient,'starter','starter:'||idx,league,9);
  end if;
  insert into commercial_billing.packs(id,core_reward_id,award_id,award_index,member_id,request,product,price,funding,draw_evidence,policy_version)
    values(pack_id,case when award is null then pack_id end,award,case when award is not null then idx end,
           recipient,pack_id,product,0,'[]',evidence,ctl.policy_version);
  for source in select * from commercial_billing.definitions where id=any(sources) order by id for share loop
    if source.rarity<>'RARE' or source.sport<>league or not source.approved
      or nullif(btrim(source.rights_reference),'') is null
      or not commercial_billing.roster_can_issue(league,source.player_id)
      or (ctl.environment<>'acceptance' and source.snapshot->'synthetic' is distinct from 'false'::jsonb)
    then raise exception 'Core source approval changed'; end if;
    insert into commercial_billing.definitions(player_id,sport,rarity,lifetime_cap,approved,rights_reference,snapshot)
      values(source.player_id,league,'CORE',null,true,source.rights_reference,source.snapshot)
      on conflict(sport,player_id,rarity) do nothing;
    select * into strict core from commercial_billing.definitions
      where sport=league and player_id=source.player_id and rarity='CORE' for update;
    if not core.approved or core.rights_reference is distinct from source.rights_reference
      or core.snapshot is distinct from source.snapshot then raise exception 'Core edition differs from the approved source'; end if;
    insert into commercial_billing.cards(definition,serial,owner_id,pack,slot)
      values(core.id,core.issued+1,recipient,pack_id,slot_index) returning id into card_id;
    insert into commercial_billing.ownership_events(card,to_member,reference) values(card_id,recipient,'pack:'||pack_id);
    slot_index:=slot_index+1;
  end loop;
  if slot_index<>9 then raise exception 'Incomplete Core pack'; end if;
  return pack_id;
end $$;

-- Select one random owner pack, or a whole welcome bundle without repeats.
-- Reserve the required positions before filling the remaining slots at random.
-- The third RB covers NFL flex. All five NRL groups are flex-eligible.
create function commercial_billing.core_nine_sources(league text,starter boolean) returns uuid[]
language plpgsql security definer set search_path='' as $$
declare
  quotas jsonb:='{}';
  chosen uuid[];
  reserved integer;
  wanted integer:=case when starter then 27 else 9 end;
  ctl commercial_billing.control;
begin
  select * into strict ctl from commercial_billing.lock_control();
  perform commercial_billing.lock_roster_issuance();
  if starter then
    quotas:=case league
      when 'afl' then '{"DEF":6,"MID":8,"FWD":6,"RUC":2}'::jsonb
      when 'nrl' then '{"WFB":2,"CTR":2,"HLF":2,"EDG":3,"MID":3}'::jsonb
      when 'nfl' then '{"QB":1,"RB":3,"WR":2,"TE":1}'::jsonb end;
  end if;
  with pool as (
    select d.id,d.snapshot->>'position' pos,
      row_number() over(partition by d.snapshot->>'position' order by random()) n
    from commercial_billing.definitions d
    where d.sport=league and d.approved and d.rarity='RARE'
      and nullif(btrim(d.rights_reference),'') is not null
      and commercial_billing.roster_can_issue(d.sport,d.player_id)
      and (ctl.environment='acceptance' or d.snapshot->'synthetic'='false'::jsonb)
      and (not starter or quotas ? (d.snapshot->>'position'))
  ), selected as (
    select id,n<=coalesce((quotas->>pos)::int,0) required from pool
    order by required desc,random() limit wanted
  )
  select array_agg(id order by id),count(*) filter(where required) into chosen,reserved from selected;
  if cardinality(chosen) is distinct from wanted or
    (starter and reserved<>(select sum(value::int) from jsonb_each_text(quotas)))
  then raise exception 'Insufficient eligible Core players'; end if;
  return chosen;
end $$;

create function commercial_billing.issue_owner_core_nines() returns trigger
language plpgsql security definer set search_path='' as $$
declare item record;
begin
  for item in select value as product,ordinality::int-1 as idx
    from jsonb_array_elements(new.products) with ordinality where value->>'type'='CORE' loop
    perform commercial_billing.allocate_core_nine(new.member_id,item.product,
      commercial_billing.core_nine_sources(item.product->>'sport',false),new.id,item.idx);
  end loop;
  return null;
end $$;
create trigger owner_core_nines after insert on commercial_billing.pack_awards
  for each row when (new.products @> '[{"type":"CORE"}]'::jsonb)
  execute function commercial_billing.issue_owner_core_nines();

create function commercial_billing.core_starter_available(m uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid()=m and exists(
    select 1 from commercial_billing.control c join auth.users u on u.id=m
    where c.id and c.issuance_enabled and u.created_at>=c.core_starter_from
      and (c.approvals->>'coreStarterValidUntil')::timestamptz>statement_timestamp()
      and not exists(select 1 from commercial_billing.core_rewards where member_id=m and origin='starter')
  )
$$;

create function commercial_billing.claim_core_starter(m uuid,league text) returns text
language plpgsql security definer set search_path='' as $$
declare
  chosen uuid[];
  product jsonb;
  issued uuid;
  prior text;
begin
  if league is null or league not in ('afl','nrl','nfl') or commercial_billing.reward_member(m) is not true
    then raise exception 'Reward eligibility required'; end if;
  perform commercial_billing.lock_control();
  insert into commercial_billing.accounts(member_id) values(m) on conflict do nothing;
  perform 1 from commercial_billing.accounts where member_id=m for update;
  select sport into prior from commercial_billing.core_rewards where member_id=m and origin='starter' limit 1;
  if found then return prior; end if;
  if commercial_billing.core_starter_available(m) is not true then raise exception 'Starter unavailable'; end if;
  chosen:=commercial_billing.core_nine_sources(league,true);
  product:=jsonb_build_object('id','starter-core-9','configurationHash','starter-core-v1','sport',league,
    'type','CORE','name','Starter Core 9 Pack','cards',9,'priceCredits',0,'origin','starter');
  for i in 1..3 loop
    issued:=commercial_billing.allocate_core_nine(m,product,chosen[(9*i-8):(9*i)],null,i);
    insert into commercial_billing.audit(actor,action,reference,details)
      values(m::text,'core-reward-issued',issued::text,jsonb_build_object('origin','starter','count',9,'sport',league));
  end loop;
  return league;
end $$;

-- A single in-app shortcut. No automatic sport selection or registration side effects on custody.
create function private.welcome_core_starter() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from commercial_billing.control c join auth.users u on u.id=new.user_id
      where c.id and c.issuance_enabled and u.created_at>=c.core_starter_from
        and (c.approvals->>'coreStarterValidUntil')::timestamptz>statement_timestamp()) then
    insert into private.social_notifications(recipient_id,type,title,href,group_key,dedupe_key)
      values(new.id,'account','Verify your account and choose one sport for three free Core 9-card packs.',
        '/profile/core-starter','Core starter packs','core-welcome:'||new.user_id)
      on conflict(dedupe_key) do nothing;
  end if;
  return null;
end $$;
create trigger welcome_core_starter after insert on private.social_profiles
  for each row execute function private.welcome_core_starter();

revoke all on function commercial_billing.allocate_core_nine(uuid,jsonb,uuid[],uuid,integer),
  commercial_billing.core_nine_sources(text,boolean), commercial_billing.issue_owner_core_nines(),
  commercial_billing.core_starter_available(uuid),commercial_billing.claim_core_starter(uuid,text),
  private.welcome_core_starter() from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;
grant execute on function commercial_billing.core_starter_available(uuid),commercial_billing.claim_core_starter(uuid,text)
  to docked_commercial_app;
