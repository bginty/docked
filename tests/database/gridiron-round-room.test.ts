import assert from "node:assert/strict";
import { test } from "node:test";
import { gridironTestDb } from "../fixtures/gridiron-round-database";
import type { GridironBoard } from "../../src/core/gridiron-rounds";

test("saved round teams lock and preserve historical scores, privacy and independent format ranks", async () => {
  const db = await gridironTestDb();
  const u = "10000000-0000-4000-8000-000000000001",
    v = "10000000-0000-4000-8000-000000000002";
  const card = "20000000-0000-4000-8000-000000000001",
    player = "30000000-0000-4000-8000-000000000001";
  const picks = JSON.stringify([{ slot: "QB1", card }]);
  const board = async (w: number, mode = "SALARY_CAP") =>
    (
      await db.query<{ b: GridironBoard }>(
        "select public_gameplay.gridiron_board(2026,$1,$2) b",
        [w, mode],
      )
    ).rows[0].b;
  const save = async (w: number, rev: number, p = picks) =>
    db.query(
      "select public_gameplay.gridiron_team(2026,$1,'SALARY_CAP',$2,$3::jsonb)",
      [w, rev, p],
    );
  try {
    await db.query("select set_config('test.member',$1,false)", [u]);
    await db.query(
      "insert into commercial_billing.definitions values($1,$2,'nfl','RARE',$3)",
      [
        card,
        player,
        JSON.stringify({ name: "Test QB", position: "QB", team: "SEA" }),
      ],
    );
    await db.query("insert into commercial_billing.packs values($1,now())", [
      card,
    ]);
    await db.query(
      "insert into commercial_billing.cards values($1,$2,false,1,$1,$1)",
      [card, u],
    );
    await db.exec(
      "insert into public_gameplay.gridiron_weeks values(2026,13,now()-interval '1 day',now()+interval '1 day',true,false)",
    );
    await save(13, 0);
    await assert.rejects(save(13, 0), /Team changed/);
    assert.equal((await board(13)).players?.length, 1);
    assert.deepEqual((await board(13)).roundRows, []);
    await db.exec(
      "update public_gameplay.gridiron_weeks set locks_at=now()-interval '1 hour'",
    );
    await assert.rejects(save(13, 1, "[]"), /Round locked/);
    let b = await board(13);
    assert.equal(b.roundRows?.[0].points, null);
    assert.equal(b.roundRows?.[0].rank, null);
    await db.query(
      "insert into public_gameplay.gridiron_points values(2026,13,$1,1005,'source-a',now())",
      [player],
    );
    b = await board(13);
    assert.equal(b.players?.[0].points, 1106);
    assert.equal(b.roundRows?.[0].rank, 1);
    assert.equal(b.seasonRows?.[0].points, 1106);
    assert.equal(b.seasonProvisional, true);
    await db.query(
      "insert into public_gameplay.gridiron_entries select season,week,$1,mode,gen_random_uuid(),slots,saved_at from public_gameplay.gridiron_entries where member=$2",
      [v, u],
    );
    b = await board(13);
    assert.deepEqual(
      b.roundRows?.map((x) => x.rank),
      [1, 1],
    );
    assert.equal(b.players?.length, 1);
    assert.equal(JSON.stringify(b).includes(v), false);
    await db.exec(
      "insert into public_gameplay.gridiron_weeks values(2026,14,now()-interval '1 hour',now()+interval '1 day',true,false)",
    );
    await assert.rejects(save(14, 1), /Seven positions required/);
    await save(14, 1, "[]");
    assert.equal((await board(13)).players?.length, 1);
    assert.equal(
      (await board(14)).seasonRows?.find((x) => x.mine)?.points,
      1106,
    );
    assert.deepEqual((await board(13, "OPEN")).roundRows, []);
    // A copy may change hands after the selection is saved. Only its owner at kickoff may score it.
    await db.exec(
      "update public_gameplay.gridiron_weeks set locks_at=now()-interval '10 minutes' where week=14",
    );
    await db.query(
      "update public_gameplay.gridiron_entries e set slots=(select slots from public_gameplay.gridiron_entries where member=$1 and week=13) where member=$1 and week=14",
      [u],
    );
    await db.query(
      "insert into commercial_billing.ownership_events(card,to_member,created_at) values($1,$2,now()-interval '40 minutes'),($1,$3,now()-interval '15 minutes'),($1,$2,now())",
      [card, u, v],
    );
    assert.deepEqual((await board(14)).players, []);
    await assert.rejects(save(14, 2), /Round locked/);
    await db.query(
      "insert into nfl_roster.current_evidence values($1,'gsis1',true)",
      [player],
    );
    await db.exec(
      "insert into sports_feed.raw_revisions values(1,'weekly','newhash','nflverse',now()+interval '1 day','{\"dataset\":\"weekly\",\"season\":2026}');insert into sports_feed.postgame_cache values(1,'weekly',now());insert into sports_feed.completions values('verified-game');update public_gameplay.gridiron_weeks set finalised=true where week=13",
    );
    const batch = JSON.stringify([
      { wk: 13, player, base: -5, game: "verified-game" },
    ]);
    await db.exec("set role docked_nfl_worker");
    const publish = async () =>
      db.query<{ changed: number }>(
        "select public_gameplay.gridiron_apply_stats(2026,1,$1) changed",
        [batch],
      );
    assert.equal((await publish()).rows[0].changed, 1);
    assert.equal((await publish()).rows[0].changed, 0);
    await db.exec("reset role");
    assert.equal((await board(13)).roundRows?.[0].points, -6);
    assert.equal(
      (await board(13)).weeks.find((w) => w.week === 13)?.final,
      false,
    );
    await db.exec("set role authenticated");
    await assert.rejects(board(13), /permission denied/);
    await db.exec("reset role;set role docked_app");
    await assert.rejects(
      db.query("select * from public_gameplay.gridiron_entries"),
      /permission denied/,
    );
    assert.equal((await board(13)).players?.length, 1);
  } finally {
    await db.close();
  }
});
