import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import config from "../../config/nfl-seven-v1.json";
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
    const hasEntry = async () => (await db.query<{ entered: boolean }>(
      "select private.gridiron_has_saved_team(2026,13,'SALARY_CAP') entered",
    )).rows[0].entered;
    assert.equal(await hasEntry(), false);
    await save(13, 0);
    assert.equal(await hasEntry(), true);
    await db.query("select set_config('test.member',$1,false)", [v]);
    assert.equal(await hasEntry(), false);
    await db.query("select set_config('test.member',$1,false)", [u]);
    const { rows: privileges } = await db.query<{allowed:boolean}>(
      "select has_function_privilege('authenticated','private.gridiron_has_saved_team(integer,integer,text)','EXECUTE') allowed",
    );
    assert.equal(privileges[0].allowed, false);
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
    await save(14, 1, "[]");
    assert.deepEqual((await board(14)).players, []);
    await save(14, 2);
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
      "insert into commercial_billing.ownership_events(card,to_member,created_at) values($1,$2,now()-interval '40 minutes'),($1,$3,now()-interval '15 minutes'),($1,$2,now())",
      [card, u, v],
    );
    assert.deepEqual((await board(14)).players, []);
    await assert.rejects(save(14, 3), /Round locked/);
    await db.query(
      "insert into nfl_roster.current_evidence values($1,'gsis1',true)",
      [player],
    );
    await db.exec("set role docked_app");
    await assert.rejects(
      db.query("select private.owner_gridiron_refresh(2026,13,'start')"),
      /Owner MFA/,
    );
    await db.query("select set_config('test.owner',$1,false)", [u]);
    const start = async () =>
      (
        await db.query<{ j: { run: string; state: string } }>(
          "select private.owner_gridiron_refresh(2026,13,'start') j",
        )
      ).rows[0].j;
    const job = await start();
    assert.equal(job.state, "started");
    assert.equal((await start()).state, "cooldown");
    const game = "2026_13_MIN_SEA";
    const receipt = JSON.stringify({
      total: 14,
      finals: [game],
      scored: 1,
      sourceHash: "a".repeat(64),
    });
    const finish = async (gameId: string) =>
      (
        await db.query<{ j: { state: string; result?: { updated: number } } }>(
          "select private.owner_gridiron_finish($1,$2,$3) j",
          [
            job.run,
            receipt,
            JSON.stringify([{ player, base: -5, game: gameId }]),
          ],
        )
      ).rows[0].j;
    await assert.rejects(finish("2026_13_DAL_SEA"), /completed-game evidence/);
    assert.equal((await finish(game)).result?.updated, 1);
    assert.equal((await finish(game)).state, "saved");
    assert.equal((await board(13)).roundRows?.[0].points, -6);
    assert.equal(
      (await board(13)).weeks.find((w) => w.week === 13)?.final,
      false,
    );
    await assert.rejects(
      db.query("select * from private.gridiron_refreshes"),
      /permission denied/,
    );
    await db.exec("reset role");
    await db.exec("set role authenticated");
    await assert.rejects(board(13), /permission denied/);
    await db.exec("reset role;set role docked_app");
    await assert.rejects(
      db.query("select * from public_gameplay.gridiron_entries"),
      /permission denied/,
    );
    assert.equal((await board(13)).players?.length, 1);
    const detail = async () => (await db.query<{ d: { points: number; serial: number; parts: unknown } | null }>(
      "select private.gridiron_card_detail(2026,13,'SALARY_CAP','QB1') d",
    )).rows[0].d;
    assert.equal((await detail())?.parts, null); // Earlier scores still display.
    await assert.rejects(db.query("select * from private.gridiron_card_lines"), /permission denied/);
    await db.exec("reset role; update private.gridiron_refreshes set started_at=now()-interval '10 minutes'; set role docked_app");
    const second = await start();
    const parts = [{ statistic: "passing_yards", quantity: 100, centipoints: 400 }];
    const finishCards = (base: number) => db.query("select private.owner_gridiron_finish_cards($1,$2,$3)", [
      second.run, receipt, JSON.stringify([{ player, base, game, parts }]),
    ]);
    await assert.rejects(finishCards(300), /Invalid scoring breakdown/);
    assert.equal((await detail())?.points, -6); // Atomic with the score write.
    await finishCards(400);
    assert.deepEqual((await detail())?.parts, parts);
    assert.equal((await detail())?.serial, 1);
    assert.equal((await detail())?.points, 440);
    await db.query("select set_config('test.member',$1,false)", ["10000000-0000-4000-8000-000000000099"]);
    assert.equal(await detail(), null);
    await db.exec("reset role; set role authenticated");
    await assert.rejects(detail(), /permission denied/);
  } finally {
    await db.close();
  }
});

test("a six-player entry with an empty QB scores in round and season standings in both formats", async () => {
  const db = await gridironTestDb();
  try {
    await db.exec("insert into public_gameplay.gridiron_weeks values (2026,14,now()-interval '2 days',now()+interval '1 day',true,false)");
    for (const mode of ["OPEN", "SALARY_CAP"]) {
      const member = randomUUID();
      await db.query("select set_config('test.member',$1,false)", [member]);
      const picks: {slot: string; card: string}[] = [];
      for (const slot of config.slots.filter((slot) => slot.id !== "QB1")) {
        const card = randomUUID(), player = randomUUID();
        await db.query("insert into commercial_billing.definitions values ($1,$2,'nfl','CORE',$3)", [
          card, player, JSON.stringify({name: slot.id, position: slot.positions[0], team: "BUF"}),
        ]);
        await db.query("insert into commercial_billing.packs values ($1,now())", [card]);
        await db.query("insert into commercial_billing.cards values ($1,$2,false,1,$1,$1)", [card, member]);
        await db.query("insert into commercial_billing.ownership_events(card,to_member,created_at) values ($1,$2,now()-interval '1 day')", [card, member]);
        await db.query("insert into public_gameplay.gridiron_points values (2026,14,$1,125,'fixture',now())", [player]);
        picks.push({slot: slot.id, card});
      }
      const team = async (revision: number | null, selections: typeof picks | null, format = mode) =>
        (await db.query<{team: {selections: typeof picks}}>(
          "select public_gameplay.gridiron_team(2026,14,$1,$2,$3::jsonb) team",
          [format, revision, selections === null ? null : JSON.stringify(selections)],
        )).rows[0].team;
      await team(0, picks.slice(0, 1));
      assert.deepEqual((await team(1, picks)).selections, picks);
      assert.deepEqual((await team(null, null)).selections, picks);
      await assert.rejects(team(1, picks), /Team changed/);
      await assert.rejects(team(2, [picks[0], picks[0]]), /Invalid cards/);
      await assert.rejects(team(0, picks, mode === "OPEN" ? "SALARY_CAP" : "OPEN"), /Copy used in other lineup/);
    }
    await db.exec("update public_gameplay.gridiron_weeks set locks_at=now()-interval '1 hour' where season=2026 and week=14");
    for (const mode of ["OPEN", "SALARY_CAP"]) {
      const { board } = (await db.query<{board: GridironBoard}>(
        "select public_gameplay.gridiron_board(2026,14,$1) board", [mode],
      )).rows[0];
      assert.equal(board.roundRows?.length, 1);
      assert.equal(board.roundRows[0].selected, 6);
      assert.equal(board.roundRows[0].played, 6);
      assert.equal(board.roundRows[0].points, 750);
      assert.equal(board.seasonRows?.[0].points, 750);
      await assert.rejects(db.query("select public_gameplay.gridiron_team(2026,14,$1,2,'[]')", [mode]), /Round locked/);
    }
  } finally {
    await db.close();
  }
});

test("both boards default to the current round and keep explicit history and future selections", async () => {
  const db = await gridironTestDb();
  try {
    await db.query("select set_config('test.member',$1,false)", [randomUUID()]);
    await db.exec(`insert into public_gameplay.gridiron_weeks values
      (2026,13,now()-interval '8 days',now()-interval '7 days',true,true),
      (2026,14,now()-interval '2 days',now()+interval '1 day',true,false),
      (2026,15,now()-interval '1 day',now()+interval '8 days',true,false),
      (2026,16,now(),now()+interval '15 days',false,false)`);
    const board = async (format: string, week: number | null = null) =>
      (await db.query<{ board: GridironBoard }>(
        "select public_gameplay.gridiron_board(2026,$1,$2) as board", [week,format],
      )).rows[0].board;
    for (const format of ["OPEN","SALARY_CAP"]) {
      assert.equal((await board(format)).week, 14);
      assert.equal((await board(format,13)).week, 13);
      assert.equal((await board(format,15)).week, 15);
      assert.deepEqual((await board(format,16)).weeks, []);
    }
    await db.exec("update public_gameplay.gridiron_weeks set locks_at=now()-interval '1 hour' where week=14");
    assert.equal((await board("OPEN")).week, 14);
    await db.exec("update public_gameplay.gridiron_weeks set finalised=true where week=14");
    assert.equal((await board("OPEN")).week, 15);
    await db.exec("update public_gameplay.gridiron_weeks set finalised=true where week=15");
    assert.equal((await board("SALARY_CAP")).week, 15);
  } finally {
    await db.close();
  }
});
