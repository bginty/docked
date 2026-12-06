// Disposable in-memory PostgreSQL. No connection URL, credentials or network clients.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { activationSQL } from "./prepare-activation.mjs";

const pg = new PGlite();
const query = async (sql, args = []) => (await pg.query(sql, args)).rows;
const scalar = async (sql, args = []) =>
  Object.values((await query(sql, args))[0])[0];
const local = (path) =>
  readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
async function loadFunction(migration, name) {
  const source = local("../../../supabase/migrations/" + migration + ".sql");
  const start = source.search(
    new RegExp(
      "create (?:or replace )?function " + name.replaceAll(".", "\\.") + "\\(",
      "i",
    ),
  );
  const end = source.indexOf("$$;", source.indexOf("as $$", start) + 5);
  assert(start >= 0 && end > start, name);
  await pg.exec(source.slice(start, end + 3));
}
const luke = "e957fdd1-20e6-4046-a5e6-062d5c5d1d4b",
  ed = "e68030d9-06fe-4c12-a234-7ea1b04c3653";
const own = randomUUID(),
  round = randomUUID(),
  frozen = randomUUID(),
  pack = randomUUID();
const setup = `
  CREATE SCHEMA auth; CREATE SCHEMA private; CREATE SCHEMA launch_transition;
  CREATE SCHEMA public_gameplay; CREATE SCHEMA commercial_billing; CREATE SCHEMA beta_fantasy;
  CREATE SCHEMA sports_feed; CREATE SCHEMA credits_sandbox;
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE docked_app;
  CREATE ROLE docked_beta_app; CREATE ROLE docked_commercial_app;
  CREATE TABLE commercial_billing.definitions(id uuid PRIMARY KEY,player_id uuid,sport text,rarity text,lifetime_cap int,issued int,approved boolean,snapshot jsonb);
  CREATE TABLE commercial_billing.cards(id uuid PRIMARY KEY,definition uuid,owner_id uuid,pack uuid,serial int,locked boolean);
  CREATE TABLE commercial_billing.packs(id uuid PRIMARY KEY,opened_at timestamptz);
  CREATE TABLE commercial_billing.listings(card uuid,state text);
  CREATE TABLE commercial_billing.recovery_cases(member_id uuid,state text);
  CREATE TABLE public_gameplay.personal_teams(member uuid,sport text,mode text,revision int,selections jsonb,PRIMARY KEY(member,sport,mode));
  CREATE TABLE public_gameplay.sports(sport text,visible boolean,play_enabled boolean);
  CREATE TABLE beta_fantasy.lineup_configurations(version text,configuration jsonb);
  CREATE TABLE beta_fantasy.editions(id uuid,player_id uuid); CREATE TABLE beta_fantasy.cards(id uuid,edition_id uuid);
  CREATE TABLE beta_fantasy.competitions(id uuid,sport text,locks_at timestamptz,scored_at timestamptz,rules jsonb);
  CREATE TABLE beta_fantasy.round_drafts(competition_id uuid,user_id uuid,selections jsonb);
  CREATE TABLE beta_fantasy.team_rollovers(competition_id uuid,user_id uuid,selections jsonb);
  CREATE TABLE beta_fantasy.entries(competition_id uuid,user_id uuid,snapshot jsonb);
  CREATE TABLE sports_feed.weekly_core_packs(sport text,receipt jsonb);
  CREATE TABLE sports_feed.free_core_roster_beta(sport text,active boolean,provider_player_id text);
  CREATE TABLE credits_sandbox.nba_fixture_players(id text,identity jsonb);
  CREATE TABLE test_inventory(payload jsonb);
  CREATE FUNCTION public_gameplay.identity() RETURNS uuid LANGUAGE sql AS $$select current_setting('fixture.member')::uuid$$;
  CREATE FUNCTION launch_transition.identity_allowed(uuid) RETURNS boolean LANGUAGE sql AS $$select $1=public_gameplay.identity()$$;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$select public_gameplay.identity()$$;
  CREATE FUNCTION private.active_member_session() RETURNS boolean LANGUAGE sql AS $$select true$$;
  CREATE FUNCTION private.community_actor(uuid,text,boolean) RETURNS uuid LANGUAGE sql AS $$select $1$$;
  CREATE FUNCTION private.social_collection_cards(uuid,jsonb) RETURNS jsonb LANGUAGE sql AS $$select $2$$;
  CREATE FUNCTION public_gameplay.round_allowed(uuid) RETURNS boolean LANGUAGE sql AS $$select exists(select from beta_fantasy.competitions where id=$1 and locks_at>now())$$;
  CREATE FUNCTION sports_feed.free_core_inventory(uuid,uuid) RETURNS jsonb LANGUAGE sql AS $$select coalesce(jsonb_agg(payload),'[]') from public.test_inventory$$;
  CREATE FUNCTION commercial_billing.lineup_inventory(uuid,uuid) RETURNS jsonb LANGUAGE sql AS $$select '[]'::jsonb$$;
  CREATE FUNCTION sports_feed.lineup_inventory_before_public(uuid,uuid) RETURNS jsonb LANGUAGE sql AS $$select '[]'::jsonb$$;
`;
try {
  await pg.exec(setup);
  await loadFunction(
    "20261101120754_commercial_google_ledger",
    "commercial_billing.definition_guard",
  );
  await pg.exec(
    "CREATE TRIGGER identity BEFORE UPDATE ON commercial_billing.definitions FOR EACH ROW EXECUTE FUNCTION commercial_billing.definition_guard()",
  );
  await loadFunction(
    "20261205020147_exclude_inactive_rugby_players_from_personal_teams",
    "public_gameplay.personal_team",
  );
  await loadFunction(
    "20261102010001_public_customer_gameplay",
    "sports_feed.lineup_inventory",
  );
  await loadFunction(
    "20261102023100_commercial_social_inventory",
    "commercial_billing.social_inventory",
  );
  await loadFunction(
    "20261021120641_multi_sport_lineup_adapters",
    "sports_feed.lineup_position_eligible",
  );
  await query(
    "select set_config('docked.public_gameplay','enabled',false),set_config('fixture.member',$1,false)",
    [own],
  );
  await query("insert into commercial_billing.packs values ($1,now())", [pack]);
  const config = {
    slots: [
      { id: "BACK1", positions: ["DEF"] },
      { id: "MID1", positions: ["MID"] },
      { id: "RUCK1", positions: ["RUC"] },
    ],
    salaries: { RARE: 100, ELITE: 200 },
    salaryCap: 7500,
  };
  const version = "docked-australian-owner-2026-10-24-v1-afl";
  await query("insert into beta_fantasy.lineup_configurations values($1,$2)", [
    version,
    JSON.stringify(config),
  ]);
  await query("insert into public_gameplay.sports values('afl',true,true)");
  await query(
    "insert into beta_fantasy.competitions values($1,'afl',now()+interval '7 days',null,$3),($2,'afl',now()-interval '7 days',now(),$3)",
    [round, frozen, JSON.stringify({ lineup_version: version })],
  );
  const ids = [];
  for (const [player, name, team, old, eligible] of [
    [luke, "Luke Jackson", "Fremantle", "MID", ["MID", "RUC"]],
    [ed, "Ed Richards", "Western Bulldogs", "DEF", ["DEF", "MID"]],
  ]) {
    const definition = randomUUID(),
      card = randomUUID();
    ids.push(card);
    await query(
      "insert into commercial_billing.definitions values($1,$2,'afl','RARE',5000,1,true,$3)",
      [
        definition,
        player,
        JSON.stringify({
          name,
          team,
          position: old,
          eligiblePositions: eligible,
        }),
      ],
    );
    await query(
      "insert into commercial_billing.cards values($1,$2,$3,$4,1,false)",
      [card, definition, own, pack],
    );
    await query("insert into test_inventory values($1)", [
      JSON.stringify({
        sport: "afl",
        id: card,
        player_id: player,
        name,
        position: old,
        eligible_positions: eligible,
      }),
    ]);
  }
  const team = (mode, rev = null, selections = null) =>
    scalar("select public_gameplay.personal_team('afl',$1,$2,$3)", [
      mode,
      rev,
      selections && JSON.stringify(selections),
    ]);
  const originalPicks = [
    { slot: "MID1", card: ids[0] },
    { slot: "BACK1", card: ids[1] },
  ];
  const correctedPicks = [
    { slot: "RUCK1", card: ids[0] },
    { slot: "MID1", card: ids[1] },
  ];
  await team("OPEN", 0, originalPicks);
  await query("insert into beta_fantasy.entries values($1,$2,$3)", [
    frozen,
    own,
    JSON.stringify([
      {
        slot: "MID1",
        card_id: ids[0],
        player_id: luke,
        position: "MID",
        points: 125,
      },
    ]),
  ]);
  const stored = async (table) =>
    await scalar(
      "select jsonb_agg(to_jsonb(t) order by t.id)::text from " + table + " t",
    );
  const cardsBefore = await stored("commercial_billing.cards"),
    defsBefore = await stored("commercial_billing.definitions");
  const historical = () =>
    scalar(
      "select snapshot::text from beta_fantasy.entries where competition_id=$1",
      [frozen],
    );
  const historyBefore = await historical();
  const socialBefore = await scalar(
    "select commercial_billing.social_inventory($1)",
    [own],
  );
  await pg.exec(local("install-proposal.sql"));
  const release = activationSQL();
  await assert.rejects(pg.exec(release), /editable team needs review/);
  await pg.exec("rollback");
  assert.deepEqual((await team("OPEN")).selections, originalPicks);
  await team("OPEN", 1, []);
  await pg.exec(release);
  await pg.exec(release);
  assert.equal(
    await scalar(
      "select count(*)::int from commercial_billing.player_positions",
    ),
    2,
  );
  for (const mode of ["OPEN", "SALARY_CAP"]) {
    const state = await team(mode);
    await assert.rejects(
      team(mode, state.revision, originalPicks),
      /Invalid cards, positions or salary/,
    );
    assert.deepEqual(
      (await team(mode, state.revision, correctedPicks)).selections,
      correctedPicks,
    );
    await team(mode, state.revision + 1, []);
  }
  const inv = await scalar("select sports_feed.lineup_inventory($1,$2)", [
    own,
    round,
  ]);
  const social = await scalar(
    "select commercial_billing.social_inventory($1)",
    [own],
  );
  for (const [player, pos, old] of [
    [luke, "RUC", "MID"],
    [ed, "MID", "DEF"],
  ]) {
    const result = inv.find((c) => c.player_id === player);
    assert.equal(result.position, pos);
    assert.deepEqual(result.eligible_positions, [pos]);
    const fits = (p) =>
      scalar("select sports_feed.lineup_position_eligible($1,$2)", [
        JSON.stringify(result),
        JSON.stringify({ positions: [p] }),
      ]);
    assert.equal(await fits(pos), true);
    assert.equal(await fits(old), false);
    assert.deepEqual(
      social.find((c) => c.player_id === player).snapshot.eligiblePositions,
      [pos],
    );
    const filtered = await scalar(
      "select count(*)::int from commercial_billing.cards c join commercial_billing.definitions d on c.definition=d.id where commercial_billing.current_card_snapshot(d.sport,d.player_id::text,d.snapshot)->>'position'=$1",
      [pos],
    );
    assert.equal(filtered, 1);
  }
  assert.equal(
    await scalar(
      "select commercial_billing.current_card_snapshot('nrl',$1,'{\"position\":\"MID\"}')->>'position'",
      [luke],
    ),
    "MID",
  );
  assert.equal(await stored("commercial_billing.cards"), cardsBefore);
  assert.equal(await stored("commercial_billing.definitions"), defsBefore);
  assert.equal(await historical(), historyBefore);
  // A later synthetic copy references the same original edition. Additional
  // rarities and future Core editions use the same canonical ID lookup.
  const newCopy = randomUUID();
  await query(
    "insert into commercial_billing.cards select $1,definition,owner_id,pack,2,false from commercial_billing.cards where id=$2",
    [newCopy, ids[0]],
  );
  const future = await scalar(
    "select commercial_billing.social_inventory($1)",
    [own],
  );
  const issued = future.find((c) => c.id === newCopy);
  assert.equal(issued.snapshot.position, "RUC");
  assert.equal(issued.serial, 2);
  for (const rarity of ["CORE", "ELITE", "ULTRA_RARE", "LEGENDARY", "ICON"]) {
    const id = randomUUID();
    await query(
      "insert into commercial_billing.definitions select $1,player_id,sport,$2,lifetime_cap,0,approved,snapshot from commercial_billing.definitions where player_id=$3 and rarity='RARE'",
      [id, rarity, luke],
    );
    assert.equal(
      await scalar(
        "select commercial_billing.current_card_snapshot(sport,player_id::text,snapshot)->>'position' from commercial_billing.definitions where id=$1",
        [id],
      ),
      "RUC",
    );
  }
  await assert.rejects(
    query("update commercial_billing.definitions set snapshot='{}'"),
    /Lifetime definition immutable/,
  );
  assert.equal(
    await scalar(
      "select has_table_privilege('authenticated','commercial_billing.player_positions','SELECT')",
    ),
    false,
  );
  assert.equal(
    await scalar(
      "select has_table_privilege('docked_commercial_app','commercial_billing.player_positions','UPDATE')",
    ),
    false,
  );
  if (process.argv.includes("--capture")) {
    const { capture } = await import("./capture.mjs");
    await capture(socialBefore, social);
  }
  console.log(
    "Passed: fail-closed activation and retry, both personal formats, round eligibility, social inventory, position filters, historical score and inventory invariants, role restrictions.",
  );
} finally {
  await pg.close();
}
