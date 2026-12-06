-- Run within a single transaction, after the web readers and DB adapters are live.
-- The release assembler includes impact.sql while holding a short write lock on team saves.
DO $activation$
DECLARE
  target record;
  expected_2026 constant text := 'https://www.afl.com.au/news/1459857/afl-fantasy-2026-every-player-position-and-price';
  expected_2027 constant text := 'https://www.afl.com.au/news/1645224/fantasy-2027-every-player-every-position/';
BEGIN
  IF EXISTS (SELECT FROM pg_temp.reviewed_team_impact WHERE NOT locked AND teams_with_ineligible_slot>0) THEN
    RAISE EXCEPTION 'An editable team needs review. Give its owner time to correct it, then repeat the preflight.';
  END IF;
  FOR target IN SELECT * FROM (VALUES
    ('e957fdd1-20e6-4046-a5e6-062d5c5d1d4b'::uuid,'Luke Jackson','Fremantle','MID','RUC',ARRAY['MID','RUC']),
    ('e68030d9-06fe-4c12-a234-7ea1b04c3653'::uuid,'Ed Richards','Western Bulldogs','DEF','MID',ARRAY['DEF','MID'])
  ) AS t(player_id,player_name,team,old_position,new_position,old_eligibility) LOOP
    IF NOT EXISTS (SELECT FROM commercial_billing.definitions d WHERE d.sport='afl' AND d.player_id=target.player_id)
      OR EXISTS (SELECT FROM commercial_billing.definitions d WHERE d.sport='afl' AND d.player_id=target.player_id
        AND (d.snapshot->>'name' IS DISTINCT FROM target.player_name OR d.snapshot->>'team' IS DISTINCT FROM target.team
          OR d.snapshot->>'position' IS DISTINCT FROM target.old_position
          OR d.snapshot->'eligiblePositions' IS DISTINCT FROM to_jsonb(target.old_eligibility)))
    THEN RAISE EXCEPTION 'Unreviewed definition for %. Review again.', target.player_name; END IF;
    INSERT INTO commercial_billing.player_positions(sport,player_id,primary_position,eligible_positions,source_2026,source_2027)
      VALUES ('afl',target.player_id,target.new_position,ARRAY[target.new_position],expected_2026,expected_2027)
      ON CONFLICT (sport,player_id) DO NOTHING;
    IF NOT EXISTS (SELECT FROM commercial_billing.player_positions r WHERE r.sport='afl' AND r.player_id=target.player_id
      AND r.primary_position=target.new_position AND r.eligible_positions=ARRAY[target.new_position]
      AND r.source_2026=expected_2026 AND r.source_2027=expected_2027) THEN
      RAISE EXCEPTION 'Existing reviewed positions differ for %', target.player_name;
    END IF;
  END LOOP;
END $activation$;
