import {
  preparePool,
  rehearsalSql,
} from "../../scripts/australian-pool-2027/prepare";
import assert from "node:assert/strict";
import test from "node:test";
import { multiSportDatabase } from "../fixtures/multi-sport-db";
import { australian2027Lineup } from "../../src/core/approved-australian-rules";

test("2027 projections preserve editions, reject incomplete starter coverage and isolate previous rounds", async () => {
  const { pg, q } = await multiSportDatabase(
    undefined,
    false,
    undefined,
    false,
    false,
    (f) =>
      f < "20261205035005" ||
      /_(sport_daily_core_claims|friend_pack_referrals|core_only_competition|core_starters_and_awards|all_sports_core_starter|australian_player_pool_2027)\.sql$/.test(
        f,
      ),
  );
  try {
    await q(`update commercial_billing.control set environment='acceptance'`);
    await q(`insert into commercial_billing.definitions(player_id,sport,rarity,lifetime_cap,approved,rights_reference,snapshot)
      select gen_random_uuid(),'nrl','RARE',5000,true,'ISOLATED FIXTURE ONLY',
        jsonb_build_object('name','Fixture '||n,'team','Old club','position',(array['EDG','HLF','CTR','WFB','MID'])[1+n%5],
          'season','ISOLATED','verifiedJerseyNumber',11,'colour','#123456','status','active','synthetic',false)
        from generate_series(1,60) n`);
    await q(`insert into commercial_billing.au_pool_2027
      select sport,player_id,'Perth Bears',array['EDG','MID'],'#15171c','#cf1830',repeat('a',64)
      from commercial_billing.definitions where sport='nrl' and snapshot->>'name'='Fixture 5'`);
    // Rehearse all resolved catalogue keys in an isolated transaction. No
    // owner, customer, card or payment rows are required for this import.
    const batch = preparePool().prepared.filter((r) => r.positions.length);
    await q(
      `insert into commercial_billing.definitions(player_id,sport,rarity,lifetime_cap,approved,rights_reference,snapshot)
      select id,sport,'RARE',5000,false,'LOCAL REHEARSAL',
      jsonb_build_object('name',name,'team',fromclub,'position',positions[1],
        'season','ISOLATED','verifiedJerseyNumber',null,'colour','#123456','status','active','synthetic',false)
      from jsonb_to_recordset($1) x(id uuid,sport text,name text,fromclub text,positions text[])`,
      [JSON.stringify(batch)],
    );
    const projection = rehearsalSql();
    assert.ok(projection.endsWith("rollback;"));
    // Replay the resolved portion a second time inside the same rollback.
    const repeat = projection.slice(projection.indexOf("do $guard$"));
    const rehearsal = await pg.exec(
      projection.replace("rollback;", () => repeat),
    );
    const summary = rehearsal.at(-2)?.rows as { count: string }[];
    assert.equal(
      summary.reduce((n, x) => n + Number(x.count), 0),
      866,
    );
    assert.equal(
      (
        await q("select count(*)::int n from commercial_billing.au_pool_2027")
      )[0].n,
      1,
    );
    const [row] =
      await q(`select d.player_id, d.snapshot, commercial_billing.season_face(d.sport,d.player_id,d.snapshot) face
      from commercial_billing.definitions d where snapshot->>'name'='Fixture 5'`);
    assert.equal(row.snapshot.team, "Old club");
    assert.equal(row.face.team, "Perth Bears");
    assert.equal(row.face.verifiedJerseyNumber, null);
    assert.deepEqual(row.face.eligible_positions, ["EDG", "MID"]);
    const enable = "select commercial_billing.enable_au_lineup_2027('nrl')";
    await assert.rejects(q(enable), /Insufficient verified starter coverage/);
    await q(`insert into commercial_billing.definitions(player_id,sport,rarity,lifetime_cap,approved,rights_reference,snapshot)
      values(gen_random_uuid(),'nrl','RARE',5000,true,'ISOLATED FIXTURE ONLY',
        '{"name":"New Hooker","team":"Perth Bears","position":"HOK","season":"ISOLATED","verifiedJerseyNumber":null,"colour":"#123456","status":"active","synthetic":false}')`);
    await q(enable);
    const expected = australian2027Lineup("nrl");
    const [current] = await q(
      "select configuration from beta_fantasy.lineup_configurations where version=$1",
      [expected.version],
    );
    assert.deepEqual(current.configuration.slots, expected.slots);
    const [former] = await q(
      "select configuration from beta_fantasy.lineup_configurations where version='docked-australian-owner-2026-10-24-v1-nrl'",
    );
    assert.equal(former.configuration.slots[8].id, "EDG3");
    await q(
      "insert into commercial_billing.au_pool_exclusions_2027 values('nrl',$1,'development',repeat('a',64))",
      [row.player_id],
    );
    const [result] = await q(
      "select commercial_billing.roster_can_issue('nrl',$1) eligible,commercial_billing.core_nine_sources('nrl',true) ids",
      [row.player_id],
    );
    assert.equal(result.eligible, false);
    assert.equal(new Set(result.ids).size, 45);
    const [check] = await q(
      `select count(*) filter(where snapshot->>'position'='HOK')::int hookers,
       count(*) filter(where player_id=$1)::int excluded from commercial_billing.definitions where id=any($2::uuid[])`,
      [row.player_id, result.ids],
    );
    assert.equal(check.hookers, 1);
    assert.equal(check.excluded, 0);
  } finally {
    await pg.close();
  }
});
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { gridironTestDb } from "../fixtures/gridiron-round-database";
import { approvedAustralianLineup } from "../../src/core/approved-australian-rules";

test("owned DPP saves, duplicate protection and occupied Edge upgrade across all formats", async () => {
  const db = await gridironTestDb();
  try {
    const sql = readFileSync(
      "supabase/migrations/20261217022809_australian_player_pool_2027.sql",
      "utf8",
    );
    await db.exec(
      "create table commercial_billing.au_pool_2027(sport text,player_id uuid,positions text[])",
    );
    const helper = readFileSync(
      "supabase/migrations/20261021120641_multi_sport_lineup_adapters.sql",
      "utf8",
    );
    const start = helper.indexOf(
      "create function sports_feed.lineup_position_eligible",
    );
    await db.exec(helper.slice(start, helper.indexOf("$$;", start) + 3));
    await db.exec(
      sql.slice(
        sql.indexOf("create or replace function public_gameplay.personal_team"),
        sql.indexOf("create or replace function sports_feed.lineup_inventory"),
      ),
    );
    const member = randomUUID(),
      pack = randomUUID();
    await db.query("select set_config('test.member',$1,false)", [member]);
    await db.query("insert into commercial_billing.packs values($1,now())", [
      pack,
    ]);
    for (const sport of ["afl", "nrl"] as const) {
      const cfg = approvedAustralianLineup(sport);
      await db.query(
        "insert into public_gameplay.sports values($1,true,true)",
        [sport],
      );
      await db.query(
        "insert into beta_fantasy.lineup_configurations values($1,$2)",
        [cfg.version, JSON.stringify(cfg)],
      );
    }
    async function card(
      sport: string,
      primary: string,
      second?: string,
      player = randomUUID(),
    ) {
      const id = randomUUID(),
        def = randomUUID();
      await db.query(
        "insert into commercial_billing.definitions values ($1,$2,$3,'CORE',$4)",
        [
          def,
          player,
          sport,
          JSON.stringify({ name: "Fixture", position: primary }),
        ],
      );
      if (second)
        await db.query(
          "insert into commercial_billing.au_pool_2027 values($1,$2,$3)",
          [sport, player, [primary, second]],
        );
      await db.query(
        "insert into commercial_billing.cards values ($1,$2,false,1,$3,$4)",
        [id, member, def, pack],
      );
      return id;
    }
    async function team(
      sport: string,
      mode: string,
      picks?: string[][],
      rev = 0,
    ) {
      const response = await db.query<{
        team: {
          selections: { slot: string; card: string }[];
          edgeChange?: string;
          revision: number;
        };
      }>("select public_gameplay.personal_team($1,$2,$3,$4) team", [
        sport,
        mode,
        rev,
        picks
          ? JSON.stringify(picks.map(([slot, card]) => ({ slot, card })))
          : null,
      ]);
      return response.rows[0].team;
    }
    const formats = ["OPEN", "SALARY_CAP", "CORE_ONLY"];
    for (const mode of formats) {
      const player = randomUUID(),
        first = await card("afl", "DEF", "MID", player),
        copy = await card("afl", "DEF", undefined, player);
      await assert.rejects(
        team("afl", mode, [["FWD1", first]]),
        /Invalid cards/,
      );
      await assert.rejects(
        team("afl", mode, [
          ["MID1", first],
          ["BACK1", copy],
        ]),
        /Invalid cards/,
      );
      assert.equal((await team("afl", mode, [["MID1", first]])).revision, 1);
      const edge = await card("nrl", "EDG");
      const old = [["EDG3", edge]];
      if (mode === "OPEN") old.push(["FLEX1", await card("nrl", "CTR")]);
      await team("nrl", mode, old);
    }
    const next = australian2027Lineup("nrl");
    await db.query(
      "insert into beta_fantasy.lineup_configurations values($1,$2)",
      [next.version, JSON.stringify(next)],
    );
    for (const mode of formats) {
      const view = await team("nrl", mode);
      assert.equal(view.edgeChange, mode === "OPEN" ? "replace" : "flex");
      assert.equal(view.selections[0].slot, "FLEX1");
      assert.equal(view.revision, 1);
      assert.equal((await team("nrl", mode)).edgeChange, view.edgeChange);
      const hook = await card("nrl", "HOK");
      await assert.rejects(
        team("nrl", mode, [["EDG1", hook]], 1),
        /Invalid cards/,
      );
      await team(
        "nrl",
        mode,
        [
          ["HOK1", hook],
          ["FLEX1", view.selections[0].card],
        ],
        1,
      );
      assert.equal((await team("nrl", mode)).revision, 2);
    }
  } finally {
    await db.close();
  }
});
