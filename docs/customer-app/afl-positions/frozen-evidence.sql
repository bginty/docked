-- SHA-256 of the original affected public competition snapshots. Aggregate output only.
SELECT count(*) AS historical_entries,
  encode(sha256(convert_to(string_agg(e.snapshot::text,'|' ORDER BY e.id),'UTF8')),'hex') AS frozen_snapshots_sha256
FROM beta_fantasy.entries e
JOIN beta_fantasy.competitions c ON c.id=e.competition_id
WHERE c.sport='afl' AND (c.scored_at IS NOT NULL OR c.locks_at<=statement_timestamp())
  AND EXISTS (SELECT FROM jsonb_array_elements(e.snapshot) p
    WHERE coalesce(p->>'canonical_player_id',p->>'player_id') IN
      ('e957fdd1-20e6-4046-a5e6-062d5c5d1d4b','e68030d9-06fe-4c12-a234-7ea1b04c3653'));
