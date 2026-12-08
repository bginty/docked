-- Bounded data correction for the two reviewed non-participants in the opening Gridiron round.
-- This transaction retains the operator's original refresh receipt and every provider-supplied score.
do $correction$
declare
  evidence constant jsonb := '[{"provider":"00-0038489","player":"b038897b-52b7-4f01-88bf-02050c9915be","game":"2026_13_KC_LA","evidence":["https://www.chiefs.com/team/transactions/2026","https://www.nfl.com/players/ben-vansumeren/stats/logs/2026/"],"basis":"Placed on injured reserve November 24 and absent from complete Round 13 statistics."},{"provider":"00-0039489","player":"9466247b-86d4-4cf7-bc6d-8e603e8e0650","game":"2026_13_LAC_TB","evidence":["https://www.chargers.com/team/transactions/2026","https://www.nfl.com/players/hayden-rucci/stats/logs/2026/"],"basis":"Waived November 10. No Week 13 appearance in the NFL player log or the full weekly statistics."}]'::jsonb;
  verified_source constant text := '07493f170060d2b0809eefc4d3e33100c6d701f30abf638d4147057503fbf7c4';
  latest private.gridiron_refreshes;
  item jsonb;
  fingerprint text;
  selected integer;
  resolved integer;
begin
  perform 1 from public_gameplay.gridiron_weeks where season=2026 and week=13 and published and locks_at<now() for update;
  if not found then raise exception 'Round 13 unavailable'; end if;
  if exists(select from private.audit_events where action='gridiron_verified_nonparticipants' and subject='2026-REG-13') then return; end if;
  if exists(select from private.gridiron_refreshes where season=2026 and week=13 and state='running' and started_at>now()-interval '5 minutes') then raise exception 'Refresh in progress'; end if;
  select * into strict latest from private.gridiron_refreshes where season=2026 and week=13 and state='saved' order by started_at desc limit 1;
  if latest.receipt->>'sourceHash' is distinct from verified_source
    or latest.receipt->>'completed' is distinct from '14' or latest.receipt->>'total' is distinct from '14'
    or latest.receipt->>'scored' is distinct from '10' or latest.receipt->>'selected' is distinct from '12'
    then raise exception 'Recheck the current postgame file and score receipt'; end if;
  for item in select value from jsonb_array_elements(evidence) loop
    if not (latest.receipt->'finals' ? (item->>'game')) or not exists
      (select from public_gameplay.gridiron_scoring_targets(2026) t where t.wk=13 and t.player=(item->>'player')::uuid and t.provider=item->>'provider')
      then raise exception 'Unverified final game or identity'; end if;
    fingerprint:=encode(sha256(convert_to(item::text||verified_source,'UTF8')),'hex');
    -- Plain inserts intentionally abort if a concurrent scorer has already supplied this player.
    insert into public_gameplay.gridiron_points(season,week,player,base_cents,source_ref,observed_at)
      values(2026,13,(item->>'player')::uuid,0,'confirmed-no-stats:'||fingerprint,clock_timestamp());
    insert into private.gridiron_card_lines(season,week,player,source_hash,base_cents,parts)
      values(2026,13,(item->>'player')::uuid,fingerprint,0,'[]');
  end loop;
  select count(*),count(p.base_cents) into selected,resolved
    from (select distinct (s.slot->>'player')::uuid as player from public_gameplay.gridiron_slots s where s.season=2026 and s.week=13) selection
    left join public_gameplay.gridiron_points p on p.season=2026 and p.week=13 and p.player=selection.player;
  if selected<>12 or resolved<>12 then raise exception 'Selected score coverage mismatch'; end if;
  update public_gameplay.gridiron_weeks set finalised=true where season=2026 and week=13;
  insert into private.audit_events(actor,action,subject,details) values
    ('approved-release-operator','gridiron_verified_nonparticipants','2026-REG-13',
     jsonb_build_object('verified',evidence,'weeklySourceHash',verified_source,'previousRefresh',latest.id,'resolved',resolved,'finalGames',14));
end $correction$;
