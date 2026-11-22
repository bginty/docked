import assert from "node:assert/strict";
import test from "node:test";
import {
  compareHighestAverage,
  matchesAverage,
  averageLabel,
} from "../../src/core/average-score";
import { indexPublishedAverages } from "../../src/server/published-player-averages";
const player = "5dc80b3e-f803-4da1-9238-a595d3941402";
const data = {
  sport: "afl",
  season: 2026,
  sourceReference: "fixture",
  publicDisplayApproval: "fixture",
  players: { [player]: { baseCentipoints: 29900, finalAppearances: 3 } },
};
test("base points per completed appearance round only after division and stay sport-scoped", () => {
  const scores = indexPublishedAverages({ datasets: [data] });
  assert.equal(scores.get("afl")?.[player], 99.67);
  assert.equal(scores.get("nfl"), undefined);
  assert.equal(scores.get("afl")?.["unknown"], undefined);
});
test("empty, zero and negative scores have distinct filtering and sorting behaviour", () => {
  assert.deepEqual([null, -5, 0, 60, null].sort(compareHighestAverage), [
    60,
    0,
    -5,
    null,
    null,
  ]);
  assert(matchesAverage(0, "known"));
  assert(!matchesAverage(null, "known"));
  assert(matchesAverage(50, "50"));
  assert(!matchesAverage(49.99, "50"));
  assert.equal(averageLabel(null), "2025 avg unavailable");
});
test("invalid appearances and conflicting sport publications fail validation", () => {
  assert.throws(() => indexPublishedAverages({ datasets: [data, data] }));
  assert.throws(() =>
    indexPublishedAverages({
      datasets: [
        {
          ...data,
          players: { [player]: { baseCentipoints: 1, finalAppearances: 0 } },
        },
      ],
    }),
  );
});
