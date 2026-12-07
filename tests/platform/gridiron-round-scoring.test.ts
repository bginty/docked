import assert from "node:assert/strict";
import { test } from "node:test";
import { gridironUpdates } from "../../src/server/gridiron-postgame";
import { nflverseFields } from "../../src/core/postgame-nflverse";
import { gridironPlayerScore } from "../../src/core/gridiron-round-scoring";
const source = {
  ...Object.fromEntries(Object.values(nflverseFields).map((k) => [k, "0"])),
  player_id: "gsis1",
  position: "QB",
  season: "2026",
  season_type: "REG",
  week: "13",
  game_id: "game",
  passing_yards: "308",
  passing_tds: "4",
  rushing_yards: "10",
};
const target = { wk: 13, player: "p1", provider: "gsis1", pos: "QB" };
test("real scoring conventions and card multiplier apply once, including negative scores", () => {
  const [result] = gridironUpdates([target], [source], new Set(["game"]), 2026);
  assert.equal(result.base, 2932);
  assert.equal(
    gridironPlayerScore(
      "QB",
      {
        ...Object.fromEntries(Object.keys(nflverseFields).map((k) => [k, 0])),
        passing_yards: 308,
        passing_touchdowns: 4,
        rushing_yards: 10,
      },
      "ULTRA_RARE",
    ).points,
    3812,
  );
});
test("incomplete, duplicated, wrong-game, wrong-season and unverified lines stay pending", () => {
  for (const rows of [
    [],
    [source, source],
    [{ ...source, passing_tds: "" }],
    [{ ...source, week: "14" }],
    [{ ...source, position: "WR" }],
    [{ ...source, season: "2025" }],
    [{ ...source, season_type: "POST" }],
    [{ ...source, game_id: "later" }],
  ]) {
    assert.equal(
      gridironUpdates([target], rows, new Set(["game"]), 2026)[0].base,
      null,
    );
  }
});
