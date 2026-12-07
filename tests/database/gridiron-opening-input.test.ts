import assert from "node:assert/strict";
import { test } from "node:test";
import { gridironTestDb } from "../fixtures/gridiron-round-database";
import { openingStatements } from "../../scripts/gridiron-opening-input";
const member = "10000000-0000-4000-8000-000000000001",
  card = "20000000-0000-4000-8000-000000000001",
  player = "30000000-0000-4000-8000-000000000001";
const capturedAt = "2026-12-07T11:32:18.052Z",
  source = {
    season: 2026,
    round: 13,
    capturedAt,
    slots: [
      {
        member,
        mode: "OPEN",
        slot: "QB1",
        card_id: card,
        player_id: player,
        player: "Test QB",
        position: "QB",
        team: "SEA",
        rarity: "CORE",
        captured_at: capturedAt,
      },
    ],
  };
const schedule = {
  games: [
    { week: 13, kickoff: 1796346900 },
    { week: 14, kickoff: 1796951700 },
  ],
};
test("the owner's retrospective Week 13 capture can be staged twice, never overwrites selections or opens entries", async () => {
  const db = await gridironTestDb();
  try {
    const sql = openingStatements(source, schedule);
    await db.exec(sql);
    await db.exec(sql);
    const result = (
      await db.query<{ entries: number; published: number }>(
        "select (select count(*)::int from public_gameplay.gridiron_entries) entries,(select count(*)::int from public_gameplay.gridiron_weeks where published) published",
      )
    ).rows[0];
    assert.deepEqual(result, { entries: 1, published: 0 });
    await assert.rejects(
      db.exec(
        openingStatements(
          { ...source, slots: [{ ...source.slots[0], rarity: "RARE" }] },
          schedule,
        ),
      ),
      /snapshot differs/,
    );
  } finally {
    await db.close();
  }
});
