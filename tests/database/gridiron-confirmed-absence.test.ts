import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { gridironTestDb } from "../fixtures/gridiron-round-database";

test("verified absences resolve a final, missing lines stay pending and provider corrections take precedence", async () => {
  const db = await gridironTestDb();
  const member = randomUUID(),
    absent = randomUUID(),
    scorer = randomUUID();
  const game = "2026_13_DAL_SEA",
    hash = "a".repeat(64);
  try {
    await db.exec(
      "insert into public_gameplay.gridiron_weeks values (2026,13,now()-interval '2 days',now()-interval '1 day',true,false)",
    );
    const slots = [absent, scorer].map((player, i) => ({
      player,
      slot: "RB" + (i + 1),
      position: "RB",
      tenths: 10,
      card: randomUUID(),
    }));
    await db.query(
      "insert into public_gameplay.gridiron_entries(season,week,member,mode,slots,saved_at) values (2026,13,$1,'OPEN',$2,now())",
      [member, JSON.stringify(slots)],
    );
    await db.query(
      "insert into nfl_roster.current_evidence values ($1,'gsis1',true),($2,'gsis2',true)",
      [absent, scorer],
    );
    await db.query(
      "insert into public_gameplay.gridiron_points values (2026,13,$1,0,$2,now())",
      [absent, "confirmed-no-stats:" + hash],
    );
    await db.query("select set_config('test.owner',$1,false)", [member]);
    async function refresh(
      points: {
        player: string;
        game: string;
        base: number;
        parts: unknown[];
      }[],
      scored: number,
    ) {
      await db.exec(
        "update private.gridiron_refreshes set started_at=now()-interval '10 minutes'",
      );
      const { j } = (
        await db.query<{
          j: { run: string; previous: { scoredPlayers: string[] } };
        }>("select private.owner_gridiron_refresh(2026,13,'start') j")
      ).rows[0];
      const { answer } = (
        await db.query<{ answer: { result: { scored: number } } }>(
          "select private.owner_gridiron_finish_cards($1,$2,$3) answer",
          [
            j.run,
            JSON.stringify({
              total: 1,
              finals: [game],
              sourceHash: hash,
              scored,
            }),
            JSON.stringify(points),
          ],
        )
      ).rows[0];
      const { finalised } = (
        await db.query<{ finalised: boolean }>(
          "select finalised from public_gameplay.gridiron_weeks where week=13",
        )
      ).rows[0];
      return {
        required: j.previous.scoredPlayers,
        scored: answer.result.scored,
        finalised,
      };
    }
    assert.deepEqual(await refresh([], 0), {
      required: [],
      scored: 1,
      finalised: false,
    });
    const line = {
      player: scorer,
      base: 100,
      game,
      parts: [{ statistic: "receptions", quantity: 1, centipoints: 100 }],
    };
    assert.deepEqual(await refresh([line], 1), {
      required: [],
      scored: 2,
      finalised: true,
    });
    assert.deepEqual(await refresh([], 2), {
      required: [scorer],
      scored: 2,
      finalised: true,
    });
    await refresh([line, { player: absent, base: 0, game, parts: [] }], 2);
    const cached = await refresh([], 2);
    assert.deepEqual(cached.required.sort(), [scorer, absent].sort());
    assert.equal(cached.finalised, true);
  } finally {
    await db.close();
  }
});
