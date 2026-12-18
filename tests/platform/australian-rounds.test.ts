import { test } from "node:test";
import assert from "node:assert/strict";
import {
  australianBoard,
  australianWeeks,
  type Participant,
} from "../../src/core/australian-rounds";
import type { StandingRound } from "../../src/core/standings";

const plans: Participant[] = [
  { mode: "SALARY_CAP", handle: "mine", mine: true, filled: 1 },
  { mode: "SALARY_CAP", handle: "empty", mine: false, filled: 0 },
  { mode: "OPEN", handle: "other", mine: false, filled: 2 },
  { mode: "CORE_ONLY", handle: "core", mine: false, filled: 3 },
];
for (const sport of ["afl", "nrl"] as const) {
  test(
    sport +
      " has every round, partial teams, isolated modes and no invented points",
    () => {
      const count = sport === "afl" ? 24 : 27;
      assert.deepEqual(
        australianWeeks[sport],
        Array.from({ length: count }, (_, i) => i + 1),
      );
      for (const week of australianWeeks[sport]) {
        for (const plan of plans.filter((p) => p.filled)) {
          const result = australianBoard(sport, plan.mode, week, [], plans);
          assert.equal(result.roundRows.length, 1);
          assert.equal(result.seasonRows.length, 1);
          assert.equal(result.status, "Upcoming");
          assert.equal(result.roundRows[0].selected, plan.filled);
          assert.equal(result.roundRows[0].name, "@" + plan.handle);
          assert.equal(result.roundRows[0].mine, plan.mine);
          assert.equal(result.seasonRows[0].played, 0);
          assert.equal(result.roundRows[0].points, null);
          assert.equal(result.seasonRows[0].rank, null);
        }
      }
    },
  );
}
const final: StandingRound = {
  sport: "afl",
  week: 1,
  mode: "SALARY_CAP",
  visible: true,
  season: "2027",
  series: "same",
  label: "1",
  competitionId: "one",
  finalised: true,
  rows: [
    {
      key: "one",
      name: "@mine",
      isMe: true,
      centipoints: 0,
      rank: 1,
      completedPlayers: 2,
      totalPlayers: 2,
      status: "final",
      lineup: null,
    },
  ],
};
test("a closed round uses its snapshot, ignores future lineups and retains an actual zero", () => {
  const result = australianBoard(
    "afl",
    "SALARY_CAP",
    1,
    [final],
    [...plans, { mode: "SALARY_CAP", handle: "late", mine: false, filled: 1 }],
  );
  assert.equal(result.roundRows.length, 1);
  assert.equal(result.status, "Final");
  assert.equal(result.roundRows[0].points, 0);
  assert.equal(result.roundRows[0].selected, 2);
  assert.equal(result.seasonRows[0].rank, 1);
});
test("season adds only matching finals through the selected round and won't double-count a planner", () => {
  const prior = { ...final, rows: [{ ...final.rows[0], centipoints: 1234 }] };
  const data = [
    prior,
    { ...prior, sport: "nrl" },
    { ...prior, visible: false },
    { ...prior, season: "2026" },
    { ...prior, mode: "OPEN" },
    { ...prior, week: 3 },
  ];
  const board = australianBoard("afl", "SALARY_CAP", 2, data, plans);
  assert.equal(board.seasonRows.length, 1);
  assert.equal(board.seasonRows[0].points, 1234);
  assert.equal(board.roundRows[0].points, null);
  assert.equal(board.included, 1);
});
test("mixed visibility and a large leaderboard retain every nonempty lineup", () => {
  const many = Array.from({ length: 151 }, (_, i) => ({
    ...plans[0],
    mine: false,
    handle: i % 2 ? "player" + i : null,
  }));
  const board = australianBoard("nrl", "SALARY_CAP", 1, [], many);
  assert.equal(board.roundRows.length, 151);
  assert.equal(new Set(board.roundRows.map((r) => r.key)).size, 151);
  assert.ok(
    board.roundRows.every((r) => !r.name.includes("null") && r.rank === null),
  );
});
test("hidden profiles are merged only with their own published result", () => {
  const published = {
    ...final,
    rows: [{ ...final.rows[0], name: "Member", isMe: false, key: "entry-1" }],
  };
  const anonymous = { ...plans[0], mine: false, handle: null };
  const board = australianBoard(
    "afl",
    "SALARY_CAP",
    2,
    [published],
    [
      anonymous,
      { ...anonymous, entryKey: "entry-1" },
      { ...anonymous, entryKey: "entry-2" },
    ],
  );
  assert.equal(board.seasonRows.length, 3);
  assert.equal(board.roundRows.length, 3);
  assert.equal(board.seasonRows.filter((r) => r.rank === 1).length, 1);
});
