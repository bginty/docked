-- Core Only has its own team and shares the existing copy ownership and position checks.
alter table public_gameplay.personal_teams drop constraint personal_teams_mode_check,
 add constraint personal_teams_mode_check check(mode in ('SALARY_CAP','OPEN') or (mode='CORE_ONLY' and sport in ('afl','nrl')));

create or replace function public_gameplay.personal_team(s text, m text, expected integer, picks jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  u uuid := public_gameplay.identity();
  cfg jsonb;
  cards jsonb;
  current_revision integer;
  saved jsonb;
  other_cards jsonb;
  matched integer;
  distinct_players integer;
  distinct_slots integer;
  payroll bigint;
begin
  if not launch_transition.identity_allowed(u) or m is null or (m not in ('SALARY_CAP','OPEN','CORE_ONLY') or (m='CORE_ONLY' and s not in ('afl','nrl')))
    or not exists (select 1 from public_gameplay.sports where sport=s and visible and play_enabled)
    or exists (select 1 from commercial_billing.recovery_cases where member_id=u and state='OPEN')
  then raise exception 'Team unavailable'; end if;

  select configuration into strict cfg from beta_fantasy.lineup_configurations
    where version=case s when 'nfl' then 'public-nfl-round-wide-practice-v1'
      when 'afl' then 'docked-australian-owner-2026-10-24-v1-afl'
      when 'nrl' then 'docked-australian-owner-2026-10-24-v1-nrl' end;

  if picks is not null then
    if jsonb_typeof(picks)<>'array' or expected is null or expected<0 then raise exception 'Invalid team'; end if;
    if jsonb_array_length(picks)>jsonb_array_length(cfg->'slots') then raise exception 'Too many positions'; end if;
    -- All saves for this member and sport share a lock. Subsequent statements must
    -- see the preceding writer's commit even when both formats were empty.
    if current_setting('transaction_isolation') not in ('read committed','read uncommitted') then
      raise exception 'Team save requires a fresh snapshot' using errcode='40001';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(u::text||':'||s,0));
    -- Serialize a save with any simultaneous transfer or lock of a selected card.
    perform 1 from commercial_billing.cards c where c.owner_id=u and c.id in
      (select (p->>'card')::uuid from jsonb_array_elements(picks) p) order by c.id for share;
  end if;
  select coalesce(jsonb_object_agg(p->>'card',t.mode),'{}') into other_cards from public_gameplay.personal_teams t
    cross join lateral jsonb_array_elements(t.selections) p
    where t.member=u and t.sport=s and t.mode<>m;
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'usedInMode',other_cards->>c.id::text,'player_id',d.player_id,'name',d.snapshot->>'name',
    'position',d.snapshot->>'position','sport',s,'tier',d.rarity,'serial',c.serial,'status','active','listed',false)
    order by d.snapshot->>'name',c.id),'[]') into cards
    from commercial_billing.cards c join commercial_billing.definitions d on d.id=c.definition
    join commercial_billing.packs p on p.id=c.pack
    where c.owner_id=u and d.sport=s and (m<>'CORE_ONLY' or d.rarity='CORE') and p.opened_at is not null and not c.locked
      and not exists (
        select 1
        from sports_feed.free_core_roster_beta r
        join credits_sandbox.nba_fixture_players p on p.id=r.provider_player_id
        where s='nrl' and r.sport=s and not r.active and p.identity->>'sport'=s
          and p.identity->>'fixturePlayerId'=d.player_id::text
      )
      and not exists(select 1 from commercial_billing.listings l where l.card=c.id and l.state='OPEN');
  select t.revision,t.selections into current_revision,saved from public_gameplay.personal_teams t
    where t.member=u and t.sport=s and t.mode=m;
  current_revision:=coalesce(current_revision,0);
  if picks is not null then
    if expected<>current_revision then raise exception 'Team changed' using errcode='40001'; end if;
    select count(*),count(distinct c->>'player_id'),count(distinct p->>'slot'),
      coalesce(sum((cfg->'salaries'->>(c->>'tier'))::integer),0)
      into matched,distinct_players,distinct_slots,payroll
      from jsonb_array_elements(picks) p
      join jsonb_array_elements(cfg->'slots') slot on slot->>'id'=p->>'slot'
      join jsonb_array_elements(cards) c on c->>'id'=p->>'card' and (slot->'positions') ? (c->>'position')
      where cfg->'salaries' ? (c->>'tier');
    if matched<>jsonb_array_length(picks) or distinct_players<>matched or distinct_slots<>matched
      or (m='SALARY_CAP' and payroll>(cfg->>'salaryCap')::integer)
    then raise exception 'Invalid cards, positions or salary'; end if;
    if exists (select from jsonb_array_elements(picks) p where other_cards ? (p->>'card')) then
      raise exception 'Copy used in other lineup';
    end if;
    saved:=picks;
    current_revision:=current_revision+1;
    insert into public_gameplay.personal_teams values(u,s,m,current_revision,saved)
      on conflict(member,sport,mode) do update set revision=excluded.revision,selections=excluded.selections;
  end if;
  -- Cards sold, listed, or locked after saving leave their positions empty on next read.
  return jsonb_build_object('configuration',cfg,'cards',cards,'revision',current_revision,'selections',
    (select coalesce(jsonb_agg(p order by seq),'[]') from jsonb_array_elements(saved) with ordinality a(p,seq)
     where exists(select 1 from jsonb_array_elements(cards) c where c->>'id'=p->>'card')));
end $$;

create or replace function sports_feed.lineup_inventory(u uuid,cid uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare inv jsonb;
begin
 if current_setting('docked.public_gameplay',true)='enabled' then
  if u is distinct from public_gameplay.identity() or not public_gameplay.round_allowed(cid) then
   raise exception 'Own competition inventory required';
  end if;
  inv:=sports_feed.free_core_inventory(u,cid)||commercial_billing.lineup_inventory(u,cid);
  select coalesce(jsonb_agg(v),'[]') into inv from
   (select distinct on(v->>'id') v from jsonb_array_elements(inv)v order by v->>'id') copies;
 else
  inv:=sports_feed.lineup_inventory_before_public(u,cid);
 end if;
 if exists(select from beta_fantasy.competitions where id=cid and rules->>'mode'='CORE_ONLY') then
  return coalesce((select jsonb_agg(card order by seq) from jsonb_array_elements(inv) with ordinality as eligible(card,seq)
   where card->>'tier'='CORE'),'[]');
 end if;
 return inv;
end $$;

-- Extend the existing versioned competition engine without replacing its lock, scoring or eligibility policies.
do $migration$
declare change record; definition text;
begin
  for change in select * from (values
    ('sports_feed.seven_command(text,jsonb,uuid)'::regprocedure,$old$c.rules->>'mode' not in('SALARY_CAP','OPEN')$old$,$new$(c.rules->>'mode' not in('SALARY_CAP','OPEN') and not (c.rules->>'mode'='CORE_ONLY' and c.sport in ('afl','nrl')))$new$),
    ('sports_feed.seven_command(text,jsonb,uuid)'::regprocedure,$old$select value into card from jsonb_array_elements(inv) where value->>'id'=item->>'card';$old$,$new$select value into card from jsonb_array_elements(inv) where value->>'id'=item->>'card' and (c.rules->>'mode'<>'CORE_ONLY' or value->>'tier'='CORE');$new$),
    ('sports_feed.seven_continue_teams()'::regprocedure,$old$c.rules->>'mode' in ('SALARY_CAP','OPEN')$old$,$new$(c.rules->>'mode' in ('SALARY_CAP','OPEN') or (c.rules->>'mode'='CORE_ONLY' and c.sport in ('afl','nrl')))$new$),
    ('sports_feed.round_wide_registration_guard()'::regprocedure,$old$new.rules->>'mode' not in ('SALARY_CAP','OPEN')$old$,$new$(new.rules->>'mode' not in ('SALARY_CAP','OPEN') and not (new.rules->>'mode'='CORE_ONLY' and new.sport in ('afl','nrl')))$new$),
    ('beta_fantasy.save_prize_schedule(uuid,text,jsonb,boolean,integer,text)'::regprocedure,$old$coalesce(c.rules->>'mode','') not in ('SALARY_CAP','OPEN')$old$,$new$(coalesce(c.rules->>'mode','') not in ('SALARY_CAP','OPEN') and not(c.sport in ('afl','nrl') and c.rules->>'mode' is not distinct from 'CORE_ONLY'))$new$),
    ('beta_fantasy.save_prize_schedule(uuid,text,jsonb,boolean,integer,text)'::regprocedure,$old$coalesce(i->>'productVersion','') not in ('standard-9-'||c.sport||'-real-roster-beta-v1','premium-9-'||c.sport||'-real-roster-beta-v1')$old$,$new$coalesce(i->>'productVersion','') not in ('standard-9-'||c.sport||'-real-roster-beta-v1','premium-9-'||c.sport||'-real-roster-beta-v1') and not(c.rules->>'mode'='CORE_ONLY' and coalesce(i->>'productVersion','') in ('standard-3-'||c.sport||'-real-roster-beta-v1','premium-3-'||c.sport||'-real-roster-beta-v1'))$new$),
    ('sports_feed.inherit_australian_prize_rules()'::regprocedure,$old$where version='docked-australian-owner-2026-10-24-v1-'||new.sport||'-'||(new.rules->>'mode')$old$,$new$where version=case when new.rules->>'mode'='CORE_ONLY' then 'core-only-weekly-2027-v1-'||new.sport else 'docked-australian-owner-2026-10-24-v1-'||new.sport||'-'||(new.rules->>'mode') end$new$),
    ('private.owner_weekly_prize_plan(text,text,date,integer,text)'::regprocedure,$old$m not in ('SALARY_CAP','OPEN')$old$,$new$(m not in ('SALARY_CAP','OPEN') and not (m='CORE_ONLY' and s in ('afl','nrl')))$new$)
  ) edits(fn,old_sql,new_sql) loop
    definition:=pg_get_functiondef(change.fn);
    if (length(definition)-length(replace(definition,change.old_sql,'')))<>length(change.old_sql) then
      raise exception 'Review installed definition of % before extending Core Only',change.fn;
    end if;
    execute replace(definition,change.old_sql,change.new_sql);
  end loop;
end $migration$;

alter table private.weekly_prize_plan_revisions drop constraint weekly_prize_plan_revisions_mode_check,
 add constraint weekly_prize_plan_revisions_mode_check check(mode in ('SALARY_CAP','OPEN') or (mode='CORE_ONLY' and sport in ('afl','nrl')));
alter table beta_fantasy.prize_schedules drop constraint prize_schedules_mode_check,
 add constraint prize_schedules_mode_check check(mode in ('SALARY_CAP','OPEN') or (mode='CORE_ONLY' and sport in ('afl','nrl')));
alter table sports_feed.activation_packages drop constraint activation_packages_mode_check,
 add constraint activation_packages_mode_check check(mode in ('SALARY_CAP','OPEN') or (mode='CORE_ONLY' and sport in ('afl','nrl')));

-- Store the same per-league plan used on Prizes. Published rounds and pack issuance follow the existing release process.
insert into sports_feed.australian_prize_rules(version,sport,configuration)
 select 'core-only-weekly-2027-v1-'||sport,sport,jsonb_build_object('version','core-only-weekly-2027-v1-'||sport,
   'sport',sport,'mode','CORE_ONLY','scope','weekly','active',false,'tiePolicy',null,'season','2027',
   'items',(select jsonb_agg(jsonb_build_object('from',lo,'to',hi,'type','pack','amount',1,
     'productVersion',lower(tier)||'-'||cards||'-'||sport||'-real-roster-beta-v1',
     'description',tier||' '||cards||'-card pack') order by lo)
    from (values(1,1,'Premium',3),(2,2,'Standard',9),(3,5,'Standard',3)) awards(lo,hi,tier,cards)))
 from (values('afl'),('nrl')) leagues(sport);
