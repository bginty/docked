-- Qualify the lineup JSON value because commercial_billing.cards also has an integer slot column.
create or replace function private.gridiron_carry_next(src public_gameplay.gridiron_entries,target_week integer) returns void
language plpgsql security definer set search_path='' as $$
declare
  cutoff timestamptz;
  lineup jsonb;
  frozen jsonb;
begin
  if target_week<=src.week then return; end if;
  select locks_at into cutoff from public_gameplay.gridiron_weeks
    where season=src.season and week=target_week and published and carry_teams and not finalised
      and locks_at>clock_timestamp() for share;
  if not found then return; end if;
  perform pg_advisory_xact_lock(hashtextextended(src.member::text||':nfl',0));
  if exists(select from public_gameplay.gridiron_entries where season=src.season and week=target_week
            and mode=src.mode and member=src.member and carry_revision=0) then return; end if;
  select configuration into strict lineup from beta_fantasy.lineup_configurations
    where version='public-nfl-round-wide-practice-v1';
  frozen:='[]'::jsonb;
  if jsonb_array_length(src.slots)>0 and private.gridiron_carry_eligible(src.member) then
    with eligible as (
      select picks.pick,picks.ord,d, (lineup->'salaries'->>d.rarity)::integer salary,
        (rules.document->'rarities'->d.rarity->>'multiplierTenths')::integer tenths
      from jsonb_array_elements(src.slots) with ordinality as picks(pick,ord)
      join commercial_billing.cards c on c.id=(pick->>'card')::uuid and c.owner_id=src.member and not c.locked
      join commercial_billing.packs pack on pack.id=c.pack and pack.opened_at is not null
      join commercial_billing.definitions d on d.id=c.definition and d.sport='nfl'
        and d.player_id=(pick->>'player')::uuid and lineup->'salaries' ? d.rarity
      join lateral jsonb_array_elements(lineup->'slots') as position_cfg(value) on position_cfg.value->>'id'=picks.pick->>'slot'
        and (position_cfg.value->'positions') ? (d.snapshot->>'position')
      join credits_sandbox.rarity_configuration rules on rules.version='docked-lifetime-rarity-v1'
      where not exists(select from commercial_billing.listings l where l.card=c.id and l.state='OPEN')
        and not exists(select from public_gameplay.gridiron_entries other cross join lateral jsonb_array_elements(other.slots) p
           where other.season=src.season and other.week=target_week and other.member=src.member and other.mode<>src.mode
             and p->>'card'=pick->>'card')
    ), costed as (
      select *,sum(salary) over(order by ord) as payroll from eligible where tenths between 10 and 15
    )
    select coalesce(jsonb_agg(jsonb_build_object('card',pick->>'card','slot',pick->>'slot','player',(d).player_id,
      'name',(d).snapshot->>'name','team',(d).snapshot->>'team','position',(d).snapshot->>'position',
      'tier',(d).rarity,'tenths',tenths) order by ord),'[]'::jsonb) into frozen from costed
      where src.mode<>'SALARY_CAP' or payroll <= (lineup->>'salaryCap')::integer;
  end if;
  -- Do not manufacture an entry from an empty team. Clearing an inherited entry
  -- still propagates, including when no cards are eligible any longer.
  insert into public_gameplay.gridiron_entries as target(season,week,member,mode,slots,saved_at,carry_revision)
    select src.season,target_week,src.member,src.mode,frozen,clock_timestamp(),1
    where clock_timestamp()<cutoff and (jsonb_array_length(frozen)>0 or exists(
      select from public_gameplay.gridiron_entries where season=src.season and week=target_week and member=src.member and mode=src.mode and carry_revision>0))
    on conflict(season,week,mode,member) do update
      set slots=excluded.slots,saved_at=excluded.saved_at,carry_revision=target.carry_revision+1
      where target.carry_revision>0 and target.slots is distinct from excluded.slots and clock_timestamp()<cutoff;
end $$;
