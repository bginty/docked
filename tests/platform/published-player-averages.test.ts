import assert from "node:assert/strict";
import test from "node:test";
import {
  compareHighestAverage,
  matchesAverage,
  averageLabel,
} from "../../src/core/average-score";
import {
  indexPublishedAverages,
  indexSeasonSummaries,
  publishedCardSummary,
  publishedAverages,
} from "../../src/server/published-player-averages";
import { cardStatisticsSeason } from "../../src/core/season-card-summary";
const player = "5dc80b3e-f803-4da1-9238-a595d3941402";
test("collection and team-picker scores match every published 2026 card back", () => {
  for (const [sport, count] of Object.entries({
    afl: 515,
    nrl: 314,
    nfl: 461,
  })) {
    const scores = publishedAverages(sport);
    assert.equal(Object.keys(scores).length, count);
    for (const [id, value] of Object.entries(scores)) {
      const card = publishedCardSummary(sport, id);
      assert.equal(card?.season, cardStatisticsSeason);
      assert.equal(card?.averageScore, value);
      assert.ok(card?.games && card.games > 0);
      assert.ok(Object.keys(card.stats).length >= 8);
    }
  }
  assert.equal(
    publishedCardSummary("nrl", "1bd689eb-42db-4083-a58c-4e63f34462e4")
      ?.averageScore,
    44,
  );
});
test("the 2026 AFL snapshot uses Classic points per home-and-away appearance", () => {
  for (const [id, average] of Object.entries(publishedAverages("afl"))) {
    const card = publishedCardSummary("afl", id);
    assert.ok(card?.games && card.games <= 23);
    const games = card.games;
    // With at most 23 games, each two-decimal per-game stat identifies one exact integer total.
    const total = (stat: string) => Math.round(card.stats[stat] * games);
    const points = 3 * total("kicks") + 2 * total("handballs") + 3 * total("marks") +
      4 * total("tackles") + 6 * total("goals") + total("behinds") +
      total("hitouts") + total("freesFor") - 3 * total("freesAgainst");
    assert.equal(total("disposals"), total("kicks") + total("handballs"));
    assert.equal(average, Math.sign(points) * Math.round(Math.abs(points) * 100 / games) / 100, id);
  }
});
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
  assert.equal(averageLabel(null), "2026 avg unavailable");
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

test("a single season file accepts precomputed AFL and NRL averages without inventing games or missing stats", () => {
  const datasets = [
    {
      ...data,
      players: {
        [player]: { averageScore: 0, stats: { kicks: 10.5, tackles: 0 } },
      },
    },
    {
      ...data,
      sport: "nrl",
      players: {
        [player]: {
          averageScore: 43.7,
          finalAppearances: 21,
          stats: { runMetres: 120.5 },
        },
      },
    },
  ];
  const indexed = indexSeasonSummaries({ datasets });
  assert.deepEqual(indexed.get("afl")?.[player], {
    season: data.season,
    averageScore: 0,
    games: null,
    stats: { kicks: 10.5, tackles: 0 },
  });
  assert.equal(indexPublishedAverages({ datasets }).get("nrl")?.[player], 43.7);
  assert.throws(() =>
    indexSeasonSummaries({
      datasets: [
        {
          ...data,
          players: {
            [player]: { averageScore: 0, stats: { passing_yards: 3 } },
          },
        },
      ],
    }),
  );
});

test("historical summaries distinguish same-name AFL players and reject inherited keys", () => {
  const bulldogs = publishedCardSummary(
    "afl",
    "4e49fc5a-989d-4b26-a4be-7ae66990459b",
  );
  const eagles = publishedCardSummary(
    "afl",
    "bc58874f-7139-4be3-a3f1-349383c0fcc4",
  );
  assert.equal(bulldogs?.games, 17);
  assert.equal(eagles?.games, 19);
  assert.equal(bulldogs?.averageScore, 77.41);
  assert.equal(eagles?.averageScore, 83.26);
  assert.notEqual(bulldogs?.averageScore, eagles?.averageScore);
  assert.equal(publishedCardSummary("afl", "__proto__"), null);
});
