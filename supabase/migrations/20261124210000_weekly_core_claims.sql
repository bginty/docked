-- The already-installed daily and referral history is immutable. A weekly
-- claim uses the same commercial receipt, Core allocator and custody events.
alter table commercial_billing.control add column weekly_core_enabled boolean not null default false;
alter table commercial_billing.control add constraint core_claim_schedule_exclusive check
  (not (daily_core_enabled and weekly_core_enabled));
alter table commercial_billing.core_rewards drop constraint core_rewards_origin_check;
alter table commercial_billing.core_rewards add constraint core_rewards_origin_check
  check (origin in ('daily','referral','weekly'));
alter table commercial_billing.core_rewards add constraint weekly_core_nine
  check (origin <> 'weekly' or card_count = 9);
create index core_weekly_latest on commercial_billing.core_rewards(member_id,created_at desc,id desc)
  where origin='weekly';

create or replace function commercial_billing.issue_core_reward(p_member uuid,p_sport text,p_count integer,p_origin text,p_key text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 ctl commercial_billing.control; source commercial_billing.definitions; core commercial_billing.definitions;
 reward commercial_billing.core_rewards; chosen uuid[]; evidence jsonb; product jsonb; cid uuid; slot_index integer:=0;
begin
 select * into strict ctl from commercial_billing.lock_control();
 insert into commercial_billing.accounts(member_id) values(p_member) on conflict do nothing;
 perform 1 from commercial_billing.accounts where member_id=p_member for update;
 if commercial_billing.reward_member(p_member) is not true then raise exception 'Reward eligibility required'; end if;
 select * into reward from commercial_billing.core_rewards where member_id=p_member and origin=p_origin and claim_key=p_key;
 if found then return reward.id; end if;
 if p_origin='daily' and p_key is distinct from commercial_billing.daily_core_day(clock_timestamp())::text
   then raise exception 'Daily window changed'; end if;
 if p_origin='weekly' and (not ctl.weekly_core_enabled or p_count<>9) then raise exception 'Weekly packs are paused'; end if;
 if not ctl.issuance_enabled then raise exception 'Card issuance is paused'; end if;
 if p_origin='daily' and not ctl.daily_core_enabled then raise exception 'Daily packs are paused'; end if;
 perform commercial_billing.lock_roster_issuance();
 select array_agg(q.id order by q.id) into chosen from (
  select d.id from commercial_billing.definitions d where d.sport=p_sport and d.approved and d.rarity='RARE'
   and nullif(btrim(d.rights_reference),'') is not null and commercial_billing.roster_can_issue(d.sport,d.player_id)
   and (ctl.environment='acceptance' or d.snapshot->'synthetic'='false'::jsonb)
   order by random() limit p_count
 ) q;
 if coalesce(cardinality(chosen),0)<>p_count then raise exception 'Insufficient eligible Core players'; end if;
 insert into commercial_billing.core_rewards(member_id,origin,claim_key,sport,card_count)
 values(p_member,p_origin,p_key,p_sport,p_count) returning * into reward;
 select jsonb_agg(jsonb_build_object('rarity','CORE','sourceDefinition',id) order by id) into evidence from unnest(chosen) as d(id);
 product:=jsonb_build_object('id',p_origin||'-core-'||p_count,'configurationHash','free-core-v1','sport',p_sport,'type','CORE','name',case p_origin when 'daily' then 'Daily Core Pack' when 'weekly' then 'Weekly Core 9 Pack' else 'Referral Core Pack' end,
  'cards',p_count,'priceCredits',0,'origin',p_origin);
 insert into commercial_billing.packs(id,core_reward_id,member_id,request,product,price,funding,draw_evidence,policy_version)
 values(reward.id,reward.id,p_member,reward.id,product,0,'[]',evidence,ctl.policy_version);
 for source in select * from commercial_billing.definitions where id=any(chosen) order by id for share loop
  if not source.approved then raise exception 'Core source approval changed'; end if;
  insert into commercial_billing.definitions(player_id,sport,rarity,lifetime_cap,approved,rights_reference,snapshot)
   values(source.player_id,source.sport,'CORE',null,true,source.rights_reference,source.snapshot)
   on conflict(sport,player_id,rarity) do nothing;
  select * into strict core from commercial_billing.definitions where sport=p_sport and player_id=source.player_id and rarity='CORE' for update;
  if not core.approved or core.rights_reference is distinct from source.rights_reference or core.snapshot is distinct from source.snapshot
   then raise exception 'Core edition differs from the approved source'; end if;
  insert into commercial_billing.cards(definition,serial,owner_id,pack,slot)
   values(core.id,core.issued+1,p_member,reward.id,slot_index) returning id into cid;
  insert into commercial_billing.ownership_events(card,to_member,reference) values(cid,p_member,'pack:'||reward.id);
  slot_index:=slot_index+1;
 end loop;
 insert into commercial_billing.audit(actor,action,reference,details)
 values(p_member::text,'core-reward-issued',reward.id::text,jsonb_build_object('origin',p_origin,'count',p_count,'sport',p_sport));
 return reward.id;
end $$;

create function commercial_billing.weekly_core_status(p_member uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare last_claim commercial_billing.core_rewards; next_at timestamptz;
begin
 if commercial_billing.reward_member(p_member) is not true then raise exception 'Reward eligibility required'; end if;
 select * into last_claim from commercial_billing.core_rewards where member_id=p_member and origin='weekly'
   order by created_at desc,id desc limit 1;
 next_at:=last_claim.created_at + interval '168 hours';
 return jsonb_build_object('member',p_member,'packId',last_claim.id,'sport',last_claim.sport,'serverTime',statement_timestamp(),
   'nextAt',next_at,'canClaim',next_at is null or statement_timestamp()>=next_at,
   'enabled',(select weekly_core_enabled and issuance_enabled from commercial_billing.control where id),
   'opened',exists(select 1 from commercial_billing.packs where id=last_claim.id and opened_at is not null));
end $$;

-- The prior weekly pack is the expected claim generation. A delayed resend
-- always recovers its original receipt, even after another week has elapsed.
create function commercial_billing.claim_weekly_core(p_member uuid,p_sport text,p_previous uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare last_claim commercial_billing.core_rewards; saved uuid;
        claim_key_value text:=coalesce(p_previous::text,'first'); ctl commercial_billing.control;
begin
 if p_sport is null or p_sport not in ('afl','nfl','nrl') or commercial_billing.reward_member(p_member) is not true then
   raise exception 'Reward eligibility required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('weekly-core:'||p_member::text,0));
 select * into strict ctl from commercial_billing.lock_control();
 select id into saved from commercial_billing.core_rewards
  where member_id=p_member and origin='weekly' and claim_key=claim_key_value;
 if found then return saved; end if;
 if not ctl.weekly_core_enabled or not ctl.issuance_enabled then raise exception 'Weekly packs are paused'; end if;
 select * into last_claim from commercial_billing.core_rewards where member_id=p_member and origin='weekly'
   order by created_at desc,id desc limit 1;
 if last_claim.id is distinct from p_previous then raise exception 'Weekly claim changed'; end if;
 if clock_timestamp()<last_claim.created_at + interval '168 hours' then raise exception 'Weekly pack not due'; end if;
 return commercial_billing.issue_core_reward(p_member,p_sport,9,'weekly',claim_key_value);
end $$;

revoke all on function commercial_billing.weekly_core_status(uuid), commercial_billing.claim_weekly_core(uuid,text,uuid)
  from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;
grant execute on function commercial_billing.weekly_core_status(uuid), commercial_billing.claim_weekly_core(uuid,text,uuid)
  to docked_commercial_app;
