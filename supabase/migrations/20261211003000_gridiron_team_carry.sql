-- Opt in each score-only round explicitly. Existing entries remain customer-managed.
alter table public_gameplay.gridiron_weeks add column carry_teams boolean not null default false;
alter table public_gameplay.gridiron_entries add column carry_revision integer not null default 0 check (carry_revision >= 0);

-- The session/MFA check stays on every customer write. An offline carry needs current
-- account eligibility, not a fabricated member session.
create function private.gridiron_carry_eligible(u uuid) returns boolean
language sql stable set search_path='' as $$
  select launch_transition.identity_allowed(u) and private.public_phone_verified(u)
    and not exists(select from commercial_billing.recovery_cases where member_id=u and state='OPEN')
    and exists(select from public_gameplay.sports where sport='nfl' and visible and play_enabled)
    and exists(
      select from public_gameplay.policy g join public.profiles p on p.id=u join auth.users a on a.id=p.id
      join lateral(select r.* from private.region_policies r where r.country=p.country and r.state=p.state
        and r.effective_from<=statement_timestamp() and r.effective_to>statement_timestamp()
        order by r.effective_from desc,r.id desc limit 1) region on true
      where g.id and g.enabled and g.valid_until>statement_timestamp() and length(g.authority)>10
        and g.terms_version is not null and g.privacy_version is not null and p.accepted_version=g.terms_version
        and p.country='AU' and p.state in ('ACT','NSW','NT','QLD','SA','TAS','VIC','WA')
        and p.age_attested and p.disabled_at is null and a.email_confirmed_at is not null
        and not coalesce(a.is_anonymous,false) and (a.banned_until is null or a.banned_until<=statement_timestamp())
        and region.approved and region.minimum_age=18 and not region.preview_community_only and region.review_at>statement_timestamp()
        and (select c.granted and c.version=g.privacy_version from private.consent_events c
             where c.user_id=u and c.purpose='privacy' order by c.created_at desc,c.id desc limit 1)
    );
$$;

-- Edits propagate into the adjacent round. Initial activation can use the most recent entry in the same season. Manual saves take
-- this advisory lock. The UPSERT independently protects an existing explicit edit.
create function private.gridiron_carry_next(src public_gameplay.gridiron_entries,target_week integer) returns void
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
      select pick,ord,d,slot, (lineup->'salaries'->>d.rarity)::integer salary,
        (rules.document->'rarities'->d.rarity->>'multiplierTenths')::integer tenths
      from jsonb_array_elements(src.slots) with ordinality as picks(pick,ord)
      join commercial_billing.cards c on c.id=(pick->>'card')::uuid and c.owner_id=src.member and not c.locked
      join commercial_billing.packs pack on pack.id=c.pack and pack.opened_at is not null
      join commercial_billing.definitions d on d.id=c.definition and d.sport='nfl'
        and d.player_id=(pick->>'player')::uuid and lineup->'salaries' ? d.rarity
      join lateral jsonb_array_elements(lineup->'slots') slot on slot->>'id'=pick->>'slot'
        and (slot->'positions') ? (d.snapshot->>'position')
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

-- The existing customer save updates slots without incrementing carry_revision.
-- This includes an explicit clear, which must take precedence over earlier rounds.
create function private.gridiron_explicit_edit() returns trigger language plpgsql set search_path='' as $$
begin
  if new.carry_revision=old.carry_revision then new.carry_revision:=0; end if;
  return new;
end $$;
create trigger gridiron_mark_explicit before update of slots on public_gameplay.gridiron_entries
  for each row execute function private.gridiron_explicit_edit();

create function private.gridiron_carry_entry() returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform private.gridiron_carry_next(new,new.week+1);
  return null;
end $$;
create trigger gridiron_carry_entry after insert or update of slots on public_gameplay.gridiron_entries
  for each row execute function private.gridiron_carry_entry();

create function private.gridiron_carry_opening() returns trigger language plpgsql security definer set search_path='' as $$
declare src public_gameplay.gridiron_entries;
begin
  if new.locks_at<=clock_timestamp() or new.finalised or not new.published or not new.carry_teams then return null; end if;
  if tg_op='UPDATE' then
    if old.published and old.carry_teams then return null; end if;
  end if;
  for src in select distinct on (member,mode) e.* from public_gameplay.gridiron_entries e
      where e.season=new.season and e.week<new.week order by member,mode,week desc loop
    perform private.gridiron_carry_next(src,new.week);
  end loop;
  return null;
end $$;
create trigger gridiron_carry_opening after insert or update of published,carry_teams on public_gameplay.gridiron_weeks
  for each row execute function private.gridiron_carry_opening();

revoke all on function private.gridiron_carry_eligible(uuid),private.gridiron_carry_next(public_gameplay.gridiron_entries,integer),
  private.gridiron_explicit_edit(),private.gridiron_carry_entry(),private.gridiron_carry_opening()
  from public,anon,authenticated,service_role,docked_app,docked_commercial_app,docked_beta_app;
