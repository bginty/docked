-- Private, season-specific overlays. Only separately reviewed IDs get rows.
-- Never replace an edition snapshot, a provider identity, or a saved lineup.
create table commercial_billing.au_pool_2027(
  sport text not null check(sport in ('afl','nrl')),
  player_id uuid not null,
  club text not null check(length(trim(club))>0),
  positions text[] not null,
  colour text not null check(colour ~ '^#[A-Fa-f0-9]{6}$'),
  accent text not null check(accent ~ '^#[A-Fa-f0-9]{6}$'),
  source_hash text not null check(source_hash ~ '^[a-f0-9]{64}$'),
  primary key(sport,player_id),
  check(array_ndims(positions)=1 and array_lower(positions,1)=1 and cardinality(positions)<=2
    and array_position(positions,null) is null and positions[1] is distinct from positions[2]
    and positions <@ case sport when 'afl' then array['DEF','MID','FWD','RUC']
      else array['WFB','CTR','HLF','EDG','HOK','MID'] end)
);
alter table commercial_billing.au_pool_2027 enable row level security;
revoke all on commercial_billing.au_pool_2027 from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;

-- Changes to new draws are independent of position and appearance corrections.
create table commercial_billing.au_pool_exclusions_2027(
  sport text not null check(sport in ('afl','nrl')), player_id uuid not null,
  reason text not null check(reason in ('development','former')),
  source_hash text not null check(source_hash ~ '^[a-f0-9]{64}$'),
  primary key(sport,player_id)
);
alter table commercial_billing.au_pool_exclusions_2027 enable row level security;
revoke all on commercial_billing.au_pool_exclusions_2027 from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;

create or replace function commercial_billing.roster_can_issue(s text,p uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((select registration='ACTIVE' from commercial_billing.current_player_roster where sport=s and player_id=p),true)
   and (s not in ('afl','nrl') or not exists(
    select from commercial_billing.au_pool_exclusions_2027 where sport=s and player_id=p))
$$;

create function commercial_billing.season_face(s text, p uuid, face jsonb) returns jsonb
language sql stable security definer set search_path='' as $$
 select case when s not in ('afl','nrl') then face else coalesce((
   select face || jsonb_build_object('position',r.positions[1],'eligible_positions',r.positions)
    || case when r.club is distinct from face->>'team'
     then jsonb_build_object('team',r.club,'colour',r.colour,'accentColour',r.accent,'verifiedJerseyNumber',null)
     else '{}'::jsonb end
   from commercial_billing.au_pool_2027 r where r.sport=s and r.player_id=p
 ),face) end
$$;
revoke all on function commercial_billing.season_face(text,uuid,jsonb) from public,anon,authenticated,service_role,docked_app,docked_beta_app;
grant execute on function commercial_billing.season_face(text,uuid,jsonb) to docked_commercial_app;

-- Reuse the exact approved registration, source and rights checks. Extend only
-- the position and club lists. Abort if a later migration changes these guards.
do $$
declare f text; original text;
begin
 original:=pg_get_functiondef('commercial_billing.official_roster_source(text,text)'::regprocedure);
 f:=replace(original,$a$('nrl','penrithpanthers.com.au')$a$,$a$('nrl','penrithpanthers.com.au'),('nrl','perthbears.com.au')$a$);
 if f=original then raise exception 'Unexpected official roster source policy'; end if;
 execute f;
 foreach original in array array[
  pg_get_functiondef('commercial_billing.apply_roster_batch(uuid,jsonb,text,jsonb)'::regprocedure),
  pg_get_functiondef('credits_sandbox.is_roster_beta_player(jsonb)'::regprocedure)
 ] loop
  f:=replace(original,$a$'WFB','CTR','HLF','EDG','MID'$a$,$a$'WFB','CTR','HLF','EDG','MID','HOK'$a$);
  if f=original then raise exception 'Unexpected roster position policy'; end if;
  execute f;
 end loop;
end $$;

-- Retain original rounds. Only install the new configuration for a sport
-- during the separate reviewed activation, after starter coverage checks.
create function commercial_billing.enable_au_lineup_2027(s text) returns void
language plpgsql security definer set search_path='' as $$
declare cfg jsonb; v text:='dynasty-2027-dpp-v1-'||s; wanted jsonb; slots jsonb;
begin
 if s is null or s not in ('afl','nrl') then raise exception 'Unsupported sport'; end if;
 perform commercial_billing.lock_control();
 perform commercial_billing.lock_roster_issuance();
 select configuration into strict cfg from beta_fantasy.lineup_configurations
  where version='docked-australian-owner-2026-10-24-v1-'||s;
 if s='nrl' then
  select jsonb_agg(case slot->>'id'
     when 'EDG3' then '{"id":"HOK1","positions":["HOK"]}'::jsonb
     when 'FLEX1' then '{"id":"FLEX1","positions":["WFB","CTR","HLF","EDG","HOK","MID"]}'::jsonb
     else slot end order by seq) into slots
  from jsonb_array_elements(cfg->'slots') with ordinality a(slot,seq);
  if jsonb_array_length(slots)<>13 or not slots @> '[{"id":"HOK1"},{"id":"FLEX1","positions":["HOK"]}]'::jsonb
   then raise exception 'Unexpected NRL formation'; end if;
  cfg:=jsonb_set(cfg,'{slots}',slots);
 end if;
 if not exists(select from commercial_billing.au_pool_2027 where sport=s) then raise exception 'No season roster'; end if;
 select jsonb_object_agg(pos,n) into wanted from (
   select slot#>>'{positions,0}' pos,count(*) n from jsonb_array_elements(cfg->'slots') slot
   where jsonb_array_length(slot->'positions')=1 group by 1
 ) groups;
 if exists(with pool as materialized (
  select d.player_id,coalesce(r.positions[1],d.snapshot->>'position') pos
  from commercial_billing.definitions d
  left join commercial_billing.au_pool_2027 r on d.sport=r.sport and d.player_id=r.player_id
  where d.sport=s and d.rarity='RARE' and d.approved and nullif(btrim(d.rights_reference),'') is not null
   and d.snapshot->'synthetic'='false'::jsonb and commercial_billing.roster_can_issue(d.sport,d.player_id)
 ) select from jsonb_each_text(wanted) q
 where (select count(distinct player_id) from pool where pos=q.key)<q.value::int
    or (select count(distinct player_id) from pool where wanted ? pos)<45
 ) then raise exception 'Insufficient verified starter coverage'; end if;
 insert into beta_fantasy.lineup_configurations(version,configuration)
 values(v,jsonb_set(cfg,'{version}',to_jsonb(v)));
end $$;
revoke all on function commercial_billing.enable_au_lineup_2027(text) from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;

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
  edge_change text;
begin
  if not launch_transition.identity_allowed(u) or m is null or (m not in ('SALARY_CAP','OPEN','CORE_ONLY') or (m='CORE_ONLY' and s not in ('afl','nrl')))
    or not exists (select 1 from public_gameplay.sports where sport=s and visible and play_enabled)
    or exists (select 1 from commercial_billing.recovery_cases where member_id=u and state='OPEN')
  then raise exception 'Team unavailable'; end if;

  select configuration into strict cfg from beta_fantasy.lineup_configurations
    where version=case when s in ('afl','nrl') and exists(
     select from beta_fantasy.lineup_configurations where version='dynasty-2027-dpp-v1-'||s)
    then 'dynasty-2027-dpp-v1-'||s else case s when 'nfl' then 'public-nfl-round-wide-practice-v1'
      when 'afl' then 'docked-australian-owner-2026-10-24-v1-afl'
      when 'nrl' then 'docked-australian-owner-2026-10-24-v1-nrl' end end;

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
    'position',coalesce(r.positions[1],d.snapshot->>'position'),'sport',s,'tier',d.rarity,'serial',c.serial,'status','active','listed',false)
    || case when r.player_id is null then '{}'::jsonb else jsonb_build_object('eligible_positions',r.positions) end
    order by d.snapshot->>'name',c.id),'[]') into cards
    from commercial_billing.cards c join commercial_billing.definitions d on d.id=c.definition
    join commercial_billing.packs p on p.id=c.pack
    left join commercial_billing.au_pool_2027 r on r.sport=d.sport and r.player_id=d.player_id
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
      join jsonb_array_elements(cards) c on c->>'id'=p->>'card' and sports_feed.lineup_position_eligible(c,slot)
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
  -- Read-only projection. Never discard an occupied Flex or auto-save a
  -- formation change. Keep all legacy copies reserved until the member edits.
  if picks is null and cfg->>'version'='dynasty-2027-dpp-v1-nrl' and
   exists(select from jsonb_array_elements(saved) item join jsonb_array_elements(cards) c on c->>'id'=item->>'card'
      where item->>'slot'='EDG3') then
    edge_change:=case when exists(select from jsonb_array_elements(saved) item
      join jsonb_array_elements(cards) c on c->>'id'=item->>'card' where item->>'slot'='FLEX1')
      then 'replace' else 'flex' end;
    select coalesce(jsonb_agg(case when item->>'slot'='EDG3'
      then jsonb_set(item,'{slot}','"FLEX1"') else item end order by ord),'[]')
      into saved from jsonb_array_elements(saved) with ordinality a(item,ord)
      where item->>'slot'<>'EDG3' or edge_change='flex';
  end if;
  -- Cards sold, listed, or locked after saving leave their positions empty on next read.
  return (case when edge_change is null then '{}'::jsonb else jsonb_build_object('edgeChange',edge_change) end)
    || jsonb_build_object('configuration',cfg,'cards',cards,'revision',current_revision,'selections',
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
 -- Only opt-in future rounds use the new eligibility. Keep old locks and
 -- submissions on their original rules and existing inventory checks.
 if exists(select from beta_fantasy.competitions where id=cid and sport in ('afl','nrl')
  and rules->>'lineup_version'='dynasty-2027-dpp-v1-'||sport) then
  select coalesce(jsonb_agg(case when r.player_id is null then card else
    card || jsonb_build_object('position',r.positions[1],'eligible_positions',r.positions,'team',r.club)
    end order by seq),'[]') into inv from jsonb_array_elements(inv) with ordinality a(card,seq)
    left join commercial_billing.au_pool_2027 r on r.sport=card->>'sport' and r.player_id::text=card->>'player_id';
 end if;
 if exists(select from beta_fantasy.competitions where id=cid and rules->>'mode'='CORE_ONLY') then
  return coalesce((select jsonb_agg(card order by seq) from jsonb_array_elements(inv) with ordinality as eligible(card,seq)
   where card->>'tier'='CORE'),'[]');
 end if;
 return inv;
end $$;

create or replace function commercial_billing.core_nine_sources(league text,starter boolean) returns uuid[]
language plpgsql security definer set search_path='' as $$
declare
  quotas jsonb:='{}';
  chosen uuid[];
  reserved integer;
  wanted integer:=case when starter then 45 else 9 end;
  ctl commercial_billing.control;
begin
  select * into strict ctl from commercial_billing.lock_control();
  perform commercial_billing.lock_roster_issuance();
  if starter then
    quotas:=case league
      when 'afl' then '{"DEF":6,"MID":8,"FWD":6,"RUC":2}'::jsonb
      when 'nrl' then case when exists(select from beta_fantasy.lineup_configurations where version='dynasty-2027-dpp-v1-nrl')
        then '{"WFB":2,"CTR":2,"HLF":2,"EDG":2,"HOK":1,"MID":3}'::jsonb
        else '{"WFB":2,"CTR":2,"HLF":2,"EDG":3,"MID":3}'::jsonb end
      when 'nfl' then '{"QB":1,"RB":3,"WR":2,"TE":1}'::jsonb end;
  end if;
  with pool as (
    select d.id,coalesce(r.positions[1],d.snapshot->>'position') pos,
      row_number() over(partition by coalesce(r.positions[1],d.snapshot->>'position') order by random()) n
    from commercial_billing.definitions d
    left join commercial_billing.au_pool_2027 r on d.sport=r.sport and d.player_id=r.player_id
    where d.sport=league and d.approved and d.rarity='RARE'
      and nullif(btrim(d.rights_reference),'') is not null
      and commercial_billing.roster_can_issue(d.sport,d.player_id)
      and (ctl.environment='acceptance' or d.snapshot->'synthetic'='false'::jsonb)
      and (not starter or quotas ? (coalesce(r.positions[1],d.snapshot->>'position')))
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
