-- Activate only reviewed weeks after loading the official schedule. Existing rounds default off.
alter table public_gameplay.gridiron_weeks add column rolling_lock boolean not null default false;
alter table public_gameplay.gridiron_entries add column edit_revision integer not null default 1,
 add column entered_at_opener boolean;
create table private.gridiron_club_kickoffs (
  season integer not null, week integer not null, club text not null, game_id uuid not null,
  kickoff timestamptz, source_url text not null, checked_at timestamptz not null default now(),
  primary key(season,week,club), foreign key(season,week) references public_gameplay.gridiron_weeks
);
-- Freeze the verified roster mapping per week, so a later change of club cannot unlock a started player.
create table private.gridiron_round_clubs (
  season integer not null,week integer not null,player uuid not null,club text not null,
  primary key(season,week,player),foreign key(season,week) references public_gameplay.gridiron_weeks
);
alter table private.gridiron_round_clubs enable row level security;
alter table private.gridiron_club_kickoffs enable row level security;
revoke all on private.gridiron_round_clubs,private.gridiron_club_kickoffs from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;

create function private.gridiron_revision() returns trigger language plpgsql set search_path='' as $$
begin
  if new.slots is distinct from old.slots then new.edit_revision:=old.edit_revision+1; end if;
  return new;
end $$;
create trigger gridiron_edit_revision before update of slots on public_gameplay.gridiron_entries
 for each row execute function private.gridiron_revision();

create function private.gridiron_club_deadline(yr integer,wk integer,pid uuid,opener timestamptz)
returns timestamptz language sql stable set search_path='' as $$
 select coalesce((select k.kickoff from private.gridiron_round_clubs p
   join private.gridiron_club_kickoffs k using(season,week,club)
   where p.season=yr and p.week=wk and p.player=pid),opener);
$$;

create function private.gridiron_rolling_team(yr integer,wk integer,fmt text,expected integer,picks jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  u uuid:=public_gameplay.identity(); w public_gameplay.gridiron_weeks; e public_gameplay.gridiron_entries;
  draft jsonb; cfg jsonb; cards jsonb; frozen jsonb:='[]'; selected jsonb; saved jsonb; pick jsonb;
  slot_cfg jsonb; card jsonb; previous jsonb; new_slot jsonb; ids text[]:='{}'; positions text[]:='{}';
  payroll bigint:=0; checked_at timestamptz; was_entered boolean; locked_slots text[];
begin
  select * into strict w from public_gameplay.gridiron_weeks where season=yr and week=wk and published and rolling_lock for share;
  if w.finalised then raise exception 'Round locked'; end if;
  if picks is not null then
    if current_setting('transaction_isolation') not in ('read committed','read uncommitted') then raise exception 'Team changed'; end if;
    perform pg_advisory_xact_lock(hashtextextended(u::text||':nfl',0));
    if jsonb_typeof(picks)<>'array' or jsonb_array_length(picks)>7 then raise exception 'Invalid team'; end if;
    perform 1 from commercial_billing.cards b where b.owner_id=u and b.id in
      (select (p->>'card')::uuid from jsonb_array_elements(picks) p) order by b.id for share;
  end if;
  -- This is the normal authenticated collection read and checks account status, recovery holds and sport access.
  draft:=public_gameplay.personal_team('nfl',fmt,null,null); cfg:=draft->'configuration';
  select * into e from public_gameplay.gridiron_entries where season=yr and week=wk and member=u and mode=fmt;
  was_entered:=found and coalesce(e.entered_at_opener,jsonb_array_length(e.slots)>0);
  if picks is not null and expected is distinct from coalesce(e.edit_revision,0) then raise exception 'Team changed' using errcode='40001'; end if;
  checked_at:=clock_timestamp();
  if checked_at>=w.locks_at and not coalesce(was_entered,false) then raise exception 'Round locked'; end if;
  select coalesce(array_agg(s->>'slot'),'{}') into locked_slots from jsonb_array_elements(e.slots) s
    where private.gridiron_club_deadline(yr,wk,(s->>'player')::uuid,w.locks_at)<=checked_at;
  -- Locked cards can subsequently be sold or listed. Keep their original snapshot visible and immutable.
  with owned as (
    select c||jsonb_build_object('usedInMode',case when exists(
      select from public_gameplay.gridiron_entries o,jsonb_array_elements(o.slots) p
      where o.season=yr and o.week=wk and o.member=u and o.mode<>fmt and p->>'card'=c->>'id'
    ) then case fmt when 'OPEN' then 'SALARY_CAP' else 'OPEN' end end,
    'kickoff',private.gridiron_club_deadline(yr,wk,(c->>'player_id')::uuid,w.locks_at)) as card
    from jsonb_array_elements(draft->'cards') c
  ), retained as (
    select jsonb_build_object('id',s->>'card','player_id',s->>'player','sport','nfl','tier',s->>'tier',
      'name',s->>'name','team',s->>'team','position',s->>'position','status','active','listed',false,
      'kickoff',private.gridiron_club_deadline(yr,wk,(s->>'player')::uuid,w.locks_at)) as card
    from jsonb_array_elements(e.slots) s where s->>'slot'=any(locked_slots)
      and not exists(select from owned where owned.card->>'id'=s->>'card')
  ) select coalesce(jsonb_agg(pool.card),'[]') into cards from (select * from owned union all select * from retained) pool;
  if picks is not null then
    if exists(select from jsonb_array_elements(e.slots) s where s->>'slot'=any(locked_slots)
      and not exists(select from jsonb_array_elements(picks) v where v->>'slot'=s->>'slot' and v->>'card'=s->>'card'))
      then raise exception 'Player locked'; end if;
    for pick in select value from jsonb_array_elements(picks) loop
      select value into slot_cfg from jsonb_array_elements(cfg->'slots') where value->>'id'=pick->>'slot';
      select value into card from jsonb_array_elements(cards) where value->>'id'=pick->>'card';
      select value into previous from jsonb_array_elements(e.slots) where value->>'slot'=pick->>'slot' and value->>'card'=pick->>'card';
      if previous is not null and pick->>'slot'=any(locked_slots) then new_slot:=previous;
      else
        if card is null or slot_cfg is null or not ((slot_cfg->'positions') ? (card->>'position')) then raise exception 'Invalid cards or positions'; end if;
        if card->>'usedInMode' is not null then raise exception 'Copy used in other lineup'; end if;
        if (card->>'kickoff')::timestamptz<=clock_timestamp() then raise exception 'Player locked'; end if;
        select jsonb_build_object('slot',pick->>'slot','card',b.id,'player',d.player_id,'tier',d.rarity,
          'name',d.snapshot->>'name','position',d.snapshot->>'position','team',d.snapshot->>'team',
          'tenths',(rar.document->'rarities'->d.rarity->>'multiplierTenths')::integer) into new_slot
          from commercial_billing.cards b join commercial_billing.definitions d on d.id=b.definition
          join credits_sandbox.rarity_configuration rar on rar.version='docked-lifetime-rarity-v1' where b.id=(card->>'id')::uuid;
      end if;
      if new_slot is null or (new_slot->>'tenths')::integer between 10 and 15 is not true
        or not (cfg->'salaries' ? (new_slot->>'tier')) or new_slot->>'slot'=any(positions)
        or new_slot->>'player'=any(ids) then raise exception 'Invalid cards or positions'; end if;
      frozen:=frozen||jsonb_build_array(new_slot);
      payroll:=payroll+(cfg->'salaries'->>(new_slot->>'tier'))::integer;
      positions:=array_append(positions,new_slot->>'slot'); ids:=array_append(ids,new_slot->>'player');
    end loop;
    if fmt='SALARY_CAP' and payroll>(cfg->>'salaryCap')::bigint then raise exception 'Invalid salary'; end if;
    -- Recheck both outgoing and incoming players immediately before writing to cover kickoff during validation.
    checked_at:=clock_timestamp();
    if checked_at>=w.locks_at and not coalesce(was_entered,false) then raise exception 'Round locked'; end if;
    if exists(select from jsonb_array_elements(coalesce(e.slots,'[]')||frozen) s
      where private.gridiron_club_deadline(yr,wk,(s->>'player')::uuid,w.locks_at)<=checked_at and
        (not coalesce(e.slots,'[]') @> jsonb_build_array(s) or not frozen @> jsonb_build_array(s)))
      then raise exception 'Player locked'; end if;
    insert into public_gameplay.gridiron_entries(season,week,mode,member,slots,saved_at) values(yr,wk,fmt,u,frozen,checked_at)
      on conflict(season,week,member,mode) do update set slots=excluded.slots,saved_at=excluded.saved_at,
        entered_at_opener=case when checked_at>=w.locks_at then was_entered end returning * into e;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('slot',s->>'slot','card',s->>'card') order by ord),'[]') into selected
    from jsonb_array_elements(e.slots) with ordinality t(s,ord)
    where exists(select from jsonb_array_elements(cards) c where c->>'id'=s->>'card');
  -- A member without an entry may explicitly reuse their private draft before the first kickoff.
  saved:=case when e.member is null then draft->'selections' else selected end;
  return draft||jsonb_build_object('cards',cards,'revision',coalesce(e.edit_revision,0),'selections',saved,
    'rolling',true,'serverTime',clock_timestamp(),'lockedSlots',locked_slots);
end $$;
revoke all on function private.gridiron_revision(),private.gridiron_club_deadline(integer,integer,uuid,timestamptz),
 private.gridiron_rolling_team(integer,integer,text,integer,jsonb)
 from public,anon,authenticated,service_role,docked_app,docked_beta_app,docked_commercial_app;

-- Preserve existing RPC signatures, permissions and the original rule for historical rounds.
do $migration$
declare def text; anchor text;
begin
  def:=pg_get_functiondef('public_gameplay.gridiron_team(integer,integer,text,integer,jsonb)'::regprocedure);
  anchor:='  select * into strict r from public_gameplay.gridiron_weeks';
  if strpos(def,anchor)=0 then raise exception 'Review changed gridiron team function'; end if;
  execute replace(def,anchor,$body$  if exists(select from public_gameplay.gridiron_weeks where season=yr and week=wk and published and rolling_lock) then
    return private.gridiron_rolling_team(yr,wk,fmt,expected,picks);
  end if;
$body$||anchor);
  def:=pg_get_functiondef('public_gameplay.gridiron_board(integer,integer,text)'::regprocedure);
  anchor:='''final'',finalised)';
  if strpos(def,anchor)=0 then raise exception 'Review changed gridiron board function'; end if;
  if strpos(def,'''serverTime'',statement_timestamp()')=0 then raise exception 'Review changed gridiron board clock'; end if;
  def:=replace(def,'''serverTime'',statement_timestamp()',$body$'serverTime',statement_timestamp(),'entered',exists(
    select from public_gameplay.gridiron_entries x where x.season=yr and x.week=r.week and x.member=u and x.mode=fmt and coalesce(x.entered_at_opener,jsonb_array_length(x.slots)>0))$body$);
  execute replace(def,anchor,$body$'final',finalised,'rolling',rolling_lock,
    'nextKickoff',(select min(k.kickoff) from private.gridiron_club_kickoffs k where k.season=gridiron_weeks.season and k.week=gridiron_weeks.week and k.kickoff>statement_timestamp()))$body$);
end $migration$;

-- Score a physical card for the member who owned it at its player's effective deadline.
-- Historical round-wide results keep the original deadline, including the original Round 13 capture.
create or replace view public_gameplay.gridiron_slots with (security_invoker=true) as
 select e.season,e.week,e.member,e.mode,e.entry_key,f.slot,f.ord,w.locks_at,w.finalised
 from public_gameplay.gridiron_entries e join public_gameplay.gridiron_weeks w using(season,week)
 cross join lateral jsonb_array_elements(e.slots) with ordinality f(slot,ord)
 cross join lateral (select case when w.rolling_lock then private.gridiron_club_deadline(e.season,e.week,(f.slot->>'player')::uuid,w.locks_at)
   else w.locks_at end as cutoff) times
 where w.published and (times.cutoff>statement_timestamp() or (e.season=2026 and e.week=13)
   or e.member=(select ev.to_member from commercial_billing.ownership_events ev where ev.card=(f.slot->>'card')::uuid
     and ev.created_at<=times.cutoff order by ev.created_at desc,ev.id desc limit 1));
