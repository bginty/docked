-- Aggregate read-only preflight. No member or card identifiers are returned.
WITH targets(player_id, replacement) AS (VALUES
  ('e957fdd1-20e6-4046-a5e6-062d5c5d1d4b'::uuid, 'RUC'),
  ('e68030d9-06fe-4c12-a234-7ea1b04c3653'::uuid, 'MID')
), known_cards AS (
  SELECT c.id::text card_id,t.player_id FROM commercial_billing.cards c
  JOIN commercial_billing.definitions d ON d.id=c.definition AND d.sport='afl'
  JOIN targets t ON t.player_id=d.player_id
  UNION SELECT c.id::text,t.player_id FROM beta_fantasy.cards c
  JOIN beta_fantasy.editions e ON e.id=c.edition_id JOIN targets t ON t.player_id=e.player_id
  UNION SELECT card->>'id',t.player_id FROM sports_feed.weekly_core_packs p
  CROSS JOIN LATERAL jsonb_array_elements(p.receipt->'cards') card
  JOIN targets t ON t.player_id::text=coalesce(card->>'canonical_player_id',card->>'player_id')
  WHERE p.sport='afl'
), teams AS (
  SELECT 'Personal '||mode kind, member, '' competition, selections,
    'docked-australian-owner-2026-10-24-v1-afl' cfg, false locked FROM public_gameplay.personal_teams WHERE sport='afl'
  UNION ALL SELECT 'Round draft',r.user_id,c.id::text,r.selections,c.rules->>'lineup_version',c.locks_at<=now() OR c.scored_at IS NOT NULL
    FROM beta_fantasy.round_drafts r JOIN beta_fantasy.competitions c ON c.id=r.competition_id WHERE c.sport='afl'
  UNION ALL SELECT 'Rollover',r.user_id,c.id::text,r.selections,c.rules->>'lineup_version',c.locks_at<=now() OR c.scored_at IS NOT NULL
    FROM beta_fantasy.team_rollovers r JOIN beta_fantasy.competitions c ON c.id=r.competition_id WHERE c.sport='afl'
  UNION ALL SELECT 'Entry',e.user_id,c.id::text,e.snapshot,c.rules->>'lineup_version',c.locks_at<=now() OR c.scored_at IS NOT NULL
    FROM beta_fantasy.entries e JOIN beta_fantasy.competitions c ON c.id=e.competition_id WHERE c.sport='afl'
), matches AS (
  SELECT DISTINCT a.kind,a.member,a.competition,a.locked,
    NOT EXISTS (SELECT FROM beta_fantasy.lineup_configurations f, jsonb_array_elements(f.configuration->'slots') sl
      WHERE f.version=a.cfg AND sl->>'id'=p->>'slot' AND (sl->'positions') ? t.replacement) mismatch
  FROM teams a CROSS JOIN LATERAL jsonb_array_elements(a.selections) p
  JOIN targets t ON t.player_id::text=coalesce(p->>'canonical_player_id',p->>'player_id')
    OR EXISTS (SELECT FROM known_cards k WHERE k.player_id=t.player_id AND k.card_id=coalesce(p->>'card',p->>'card_id',p->>'id'))
    OR coalesce(p->>'card',p->>'card_id',p->>'id')=md5('public-free-core-v1:'||a.member::text||':'||t.player_id::text)::uuid::text
)
SELECT a.kind, a.locked, count(*) AS saved_teams,
  count(*) FILTER (WHERE EXISTS (SELECT FROM matches m WHERE (m.kind,m.member,m.competition)=(a.kind,a.member,a.competition))) AS teams_with_either_player,
  count(*) FILTER (WHERE EXISTS (SELECT FROM matches m WHERE (m.kind,m.member,m.competition)=(a.kind,a.member,a.competition) AND m.mismatch)) AS teams_with_ineligible_slot
FROM teams a GROUP BY a.kind,a.locked ORDER BY a.kind,a.locked;
