-- Review proposal. Run only after schema and CRM compatibility approval.
-- Install empty so web readers and validators can be released before activation.
BEGIN;
CREATE TABLE commercial_billing.player_positions (
  sport text NOT NULL CHECK (sport='afl'),
  player_id uuid NOT NULL,
  primary_position text NOT NULL CHECK (primary_position IN ('DEF','MID','RUC','FWD')),
  eligible_positions text[] NOT NULL CHECK (
    cardinality(eligible_positions)>0 AND primary_position=ANY(eligible_positions)
    AND eligible_positions <@ ARRAY['DEF','MID','RUC','FWD']::text[]
    AND array_position(eligible_positions,NULL) IS NULL
  ),
  source_2026 text NOT NULL,
  source_2027 text NOT NULL,
  PRIMARY KEY (sport,player_id)
);
ALTER TABLE commercial_billing.player_positions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON commercial_billing.player_positions FROM PUBLIC, anon, authenticated, service_role, docked_app, docked_beta_app, docked_commercial_app;
GRANT SELECT ON commercial_billing.player_positions TO docked_app,docked_commercial_app;
CREATE POLICY reviewed_positions ON commercial_billing.player_positions FOR SELECT TO docked_app,docked_commercial_app USING (true);

-- Keep edition evidence and past competition snapshots byte-for-byte intact.
-- Text comparison also accepts legacy non-UUID player keys without casting them.
CREATE FUNCTION commercial_billing.current_card_snapshot(s text, player text, card jsonb)
RETURNS jsonb LANGUAGE sql STABLE STRICT SECURITY INVOKER SET search_path='' AS $$
  SELECT CASE WHEN s='afl' THEN coalesce((
    SELECT card || jsonb_build_object('position',r.primary_position)
      || CASE WHEN card ? 'eligible_positions' THEN jsonb_build_object('eligible_positions',r.eligible_positions) ELSE '{}'::jsonb END
      || CASE WHEN card ? 'eligiblePositions' THEN jsonb_build_object('eligiblePositions',r.eligible_positions) ELSE '{}'::jsonb END
    FROM commercial_billing.player_positions r WHERE r.sport=s AND r.player_id::text=player
  ),card) ELSE card END
$$;
REVOKE ALL ON FUNCTION commercial_billing.current_card_snapshot(text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role,docked_beta_app;
GRANT EXECUTE ON FUNCTION commercial_billing.current_card_snapshot(text,text,jsonb) TO docked_app,docked_commercial_app;

-- Run only against the reviewed function bodies. Preserve owner, security mode,
-- search_path, grants, ACLs and the existing authentication/locking predicates.
DO $review$
DECLARE
  item record;
  definition text;
  observed text;
BEGIN
  FOR item IN SELECT * FROM (VALUES
    ('public_gameplay.personal_team(text,text,integer,jsonb)','cb2f8b9e6d9d8beaee708dca6d5c949c',
      '''position'',d.snapshot->>''position''','''position'',commercial_billing.current_card_snapshot(d.sport,d.player_id::text,d.snapshot)->>''position'''),
    ('sports_feed.lineup_inventory(uuid,uuid)','318ff4b7c117ba98652982fee460ff87',
      'jsonb_agg(v) from (select distinct on(v->>''id'')',
      'jsonb_agg(commercial_billing.current_card_snapshot(coalesce(v->>''sport'',''''),coalesce(v->>''canonical_player_id'',v->>''player_id'',''''),v)) from (select distinct on(v->>''id'')'),
    ('commercial_billing.social_inventory(uuid)','2914e1b3b566e6932082c4491e2edfbd',
      '''snapshot'',c.snapshot','''snapshot'',commercial_billing.current_card_snapshot(c.sport,c.player_id::text,c.snapshot)')
  ) AS reviewed(signature,body_hash,original,replacement) LOOP
    SELECT pg_get_functiondef(p.oid),md5(replace(p.prosrc,chr(13),''))
      INTO STRICT definition,observed FROM pg_proc p WHERE p.oid=item.signature::regprocedure;
    IF observed<>item.body_hash OR length(definition)-length(replace(definition,item.original,''))<>length(item.original) THEN
      RAISE EXCEPTION 'Source drift on %. Stop for compatibility review.',item.signature;
    END IF;
    EXECUTE replace(definition,item.original,item.replacement);
  END LOOP;
END $review$;
COMMIT;
