-- Participation only. A saved lineup is not a submitted or scored entry.
-- Return no picks, cards, member ids or private profile fields to the caller.
create function public_gameplay.australian_participants(s text, entrant_ids uuid[] default '{}')
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare
  u uuid := public_gameplay.identity();
  viewer uuid;
begin
  if u is null or launch_transition.identity_allowed(u) is not true
    or s is null or s not in ('afl','nrl')
    or not exists (select from public_gameplay.sports where sport=s and visible and play_enabled)
    then raise exception 'Rankings unavailable'; end if;
  select id into viewer from private.social_profiles where user_id=u;

  -- Mirror personal_team's read projection, including legacy Edge -> Flex.
  -- Keep position changes visible until reviewed, just as they are on the field.
  return (
    with available as (
      select t.member, t.mode, pick->>'slot' as slot
        from public_gameplay.personal_teams t
        join public.profiles pr on pr.id=t.member and pr.disabled_at is null
        cross join lateral jsonb_array_elements(t.selections) pick
        join commercial_billing.cards c on c.id=(pick->>'card')::uuid and c.owner_id=t.member
        join commercial_billing.definitions d on d.id=c.definition and d.sport=t.sport
        join commercial_billing.packs p on p.id=c.pack and p.opened_at is not null
       where t.sport=s and not c.locked and t.mode in ('CORE_ONLY','SALARY_CAP','OPEN')
         and (t.mode<>'CORE_ONLY' or d.rarity='CORE')
         and not exists (select from commercial_billing.listings l where l.card=c.id and l.state='OPEN')
         and not exists (
           select from sports_feed.free_core_roster_beta r
           join credits_sandbox.nba_fixture_players fp on fp.id=r.provider_player_id
           where s='nrl' and r.sport=s and not r.active and fp.identity->>'sport'=s
             and fp.identity->>'fixturePlayerId'=d.player_id::text
         )
    ), counts as (
      select member, mode, count(distinct case when s='nrl' and slot='EDG3' then 'FLEX1' else slot end) as filled
      from available group by member,mode
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'mode', a.mode, 'mine', a.member=u, 'filled', a.filled,
      'handle', e.handle,
      -- Only match against entries already visible in this request. Private
      -- profiles can share a label without merging two different people.
      'entryKey', 'entry-' || array_position(entrant_ids, a.member)
    ) order by a.mode, lower(e.handle), a.filled desc),'[]'::jsonb)
    from counts a
    left join private.social_profiles e on e.user_id=a.member
      and e.status in ('active','restricted') and private.social_profile_visible(viewer,e.id)
    where a.filled>0
  );
end
$$;

revoke all on function public_gameplay.australian_participants(text,uuid[]) from public, anon, authenticated, service_role;
grant execute on function public_gameplay.australian_participants(text,uuid[]) to docked_app;
