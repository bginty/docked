-- Omit withdrawn Rugby players from both the picker and its save validation.
create or replace function public_gameplay.personal_team(s text, m text, expected integer, picks jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  u uuid := public_gameplay.identity();
  cfg jsonb;
  cards jsonb;
  current_revision integer;
  saved jsonb;
  other_mode text := case m when 'OPEN' then 'SALARY_CAP' else 'OPEN' end;
  other_cards text[];
  matched integer;
  distinct_players integer;
  distinct_slots integer;
  payroll bigint;
begin
  if not launch_transition.identity_allowed(u) or m is null or m not in ('SALARY_CAP','OPEN')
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
  select array(select p->>'card' from public_gameplay.personal_teams t
    cross join lateral jsonb_array_elements(t.selections) p
    where t.member=u and t.sport=s and t.mode=other_mode) into other_cards;
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'usedInMode',case when c.id::text=any(other_cards) then other_mode end,'player_id',d.player_id,'name',d.snapshot->>'name',
    'position',d.snapshot->>'position','sport',s,'tier',d.rarity,'serial',c.serial,'status','active','listed',false)
    order by d.snapshot->>'name',c.id),'[]') into cards
    from commercial_billing.cards c join commercial_billing.definitions d on d.id=c.definition
    join commercial_billing.packs p on p.id=c.pack
    where c.owner_id=u and d.sport=s and p.opened_at is not null and not c.locked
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
    if exists (select from jsonb_array_elements(picks) p where p->>'card'=any(other_cards)) then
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
