-- Gridiron awards points to each selected player. Empty positions add no points.
create or replace function public_gameplay.gridiron_team(yr integer, wk integer, fmt text, expected integer, picks jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid := public_gameplay.identity(); r public_gameplay.gridiron_weeks; draft jsonb; frozen jsonb; checked_at timestamptz;
begin
  select * into strict r from public_gameplay.gridiron_weeks where season=yr and week=wk and published for share;
  if clock_timestamp()<r.opens_at or clock_timestamp()>=r.locks_at then raise exception 'Round locked'; end if;
  draft:=public_gameplay.personal_team('nfl',fmt,expected,picks);
  if picks is null then
    select slots into frozen from public_gameplay.gridiron_entries where season=yr and week=wk and member=u and mode=fmt;
    if found then
      draft:=jsonb_set(draft,'{selections}',(select coalesce(jsonb_agg(jsonb_build_object('slot',p->>'slot','card',p->>'card') order by ord),'[]'::jsonb)
        from jsonb_array_elements(frozen) with ordinality s(p,ord)
        where exists (select 1 from jsonb_array_elements(draft->'cards') c where c->>'id'=p->>'card')));
    end if;
    return draft;
  end if;
  if exists(select from public_gameplay.gridiron_entries e
    cross join lateral jsonb_array_elements(e.slots) other
    join lateral jsonb_array_elements(picks) pick on pick->>'card'=other->>'card'
    where e.season=yr and e.week=wk and e.member=u and e.mode<>fmt)
    then raise exception 'Copy used in other lineup'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('card',p->>'card','slot',p->>'slot','player',c->>'player_id',
    'name',c->>'name','position',c->>'position','team',d.snapshot->>'team','tier',c->>'tier',
    'tenths',(rules.document->'rarities'->(c->>'tier')->>'multiplierTenths')::integer) order by ord),'[]'::jsonb)
    into frozen from jsonb_array_elements(draft->'selections') with ordinality s(p,ord)
    join lateral jsonb_array_elements(draft->'cards') c on c->>'id'=p->>'card'
    join commercial_billing.cards b on b.id=(c->>'id')::uuid join commercial_billing.definitions d on d.id=b.definition
    join credits_sandbox.rarity_configuration rules on rules.version='docked-lifetime-rarity-v1';
  if jsonb_array_length(frozen)<>jsonb_array_length(picks) or exists
    (select 1 from jsonb_array_elements(frozen) f where (f->>'tenths')::int between 10 and 15 is not true)
    then raise exception 'Round card configuration unavailable'; end if;
  checked_at:=clock_timestamp();
  if checked_at>=r.locks_at then raise exception 'Round locked'; end if;
  insert into public_gameplay.gridiron_entries(season,week,member,mode,slots,saved_at) values(yr,wk,u,fmt,frozen,checked_at)
    on conflict(season,week,mode,member) do update set slots=excluded.slots,saved_at=excluded.saved_at;
  return draft;
end $$;

revoke all on function public_gameplay.gridiron_team(integer,integer,text,integer,jsonb)
  from public,anon,authenticated,service_role,docked_beta_app,docked_commercial_app;
grant execute on function public_gameplay.gridiron_team(integer,integer,text,integer,jsonb) to docked_app;
