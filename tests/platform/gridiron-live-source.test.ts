import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  espnGames,
  espnStatistics,
  readLiveRoundScores,
} from "../../src/server/gridiron-live-source";
import { gridironPlayerScore } from "../../src/core/gridiron-round-scoring";
const fixture = async (name: string) =>
  JSON.parse(
    await readFile(`tests/fixtures/gridiron-live/${name}.json`, "utf8"),
  );
test("real Week 15 box score includes Allen's successful two-point rush", async () => {
  const reference = await fixture("allen");
  const stats = espnStatistics(reference);
  assert.equal(stats.rushing_two_point_conversions, 1);
  assert.equal(gridironPlayerScore("QB", stats, "CORE").base, 3254);
  assert.throws(
    () =>
      espnStatistics(reference, {
        event: "401873126",
        team: "3",
        athlete: "4431611",
      }),
    /identity/,
  );
  const broken = await fixture("allen");
  broken.splits.categories = broken.splits.categories.filter(
    (c: { name: string }) => c.name !== "general",
  );
  assert.throws(() => espnStatistics(broken), /Incomplete/);
});
test("full round identity and status are validated before any points", async () => {
  const raw = await fixture("scoreboard");
  const games = espnGames(raw, 15);
  assert.equal(games.length, 16);
  assert.deepEqual(
    games
      .filter((g) => g.final)
      .map((g) => g.game)
      .sort(),
    ["2026_15_CHI_BUF", "2026_15_SEA_PHI", "2026_15_SF_LAC"],
  );
  assert.throws(() => espnGames(raw, 16), /identity/);
  raw.events.push(raw.events[0]);
  assert.throws(() => espnGames(raw, 15));
});
test("independent live source handles quarter/half/final, failure, identity and reconciliation", async () => {
  const target = {
    wk: 15,
    player: "f6ad513d-f78d-4948-81a3-0c56645f7d36",
    pos: "QB",
    provider: "00-0034857",
  };
  const scoreboard = await fixture("scoreboard");
  scoreboard.events = scoreboard.events.filter(
    (e: { id: string }) => e.id === "401873126",
  );
  const summary = await fixture("401873126");
  const statistics = await fixture("allen");
  let statFailure = false,
    duplicateMapping = false;
  const fetcher: typeof fetch = async (url) => {
    const u = String(url);
    if (u.includes("scoreboard")) return Response.json(scoreboard);
    if (u.includes("summary?")) return Response.json(summary);
    if (u.includes("statistics/0"))
      return statFailure
        ? new Response(null, { status: 503 })
        : Response.json(statistics);
    if (u.endsWith("players.csv"))
      return new Response(
        "gsis_id,espn_id,position\n00-0034857,3918298,QB\n" +
          (duplicateMapping ? "00-0034857,111,QB\n" : ""),
      );
    return new Response(null, { status: 503 }); // Canonical outage does not block live updates.
  };
  for (const phase of ["in", "post"] as const) {
    scoreboard.events[0].competitions[0].status.type = {
      state: phase,
      completed: phase === "post",
    };
    summary.header.competitions[0].status.type = {
      state: phase,
      completed: phase === "post",
    };
    const result = await readLiveRoundScores(15, [target], {}, fetcher);
    assert.equal(result.points.length, 1);
    assert.equal(result.points[0].base, 3254);
    assert.equal(result.receipt.finals.length, phase === "post" ? 1 : 0);
    assert.equal(result.receipt.liveGames.length, phase === "in" ? 1 : 0);
    assert.equal(
      result.receipt.awaitingReconciliation,
      phase === "post" ? 1 : 0,
    );
    assert.deepEqual(result.receipt.verifiedPlayers, []);
  }
  statFailure = true;
  const failed = await readLiveRoundScores(15, [target], {}, fetcher);
  assert.deepEqual(failed.points, []); // Never replace an existing score with zero.
  assert.equal(failed.receipt.awaitingStats, 1);
  statFailure = false;
  duplicateMapping = true;
  assert.deepEqual(
    (await readLiveRoundScores(15, [target], {}, fetcher)).points,
    [],
  );
  duplicateMapping = false;
  // Once canonical, a player can never be overwritten by the provisional source.
  assert.deepEqual(
    (
      await readLiveRoundScores(
        15,
        [target],
        { verifiedPlayers: [target.player] },
        fetcher,
      )
    ).points,
    [],
  );
  scoreboard.events[0].competitions[0].status.type = {
    state: "in",
    completed: false,
  };
  await assert.rejects(
    readLiveRoundScores(15, [target], { finals: ["2026_15_CHI_BUF"] }, fetcher),
    /regressed/,
  );
});

test("canonical updates remain available when the live scoreboard is down", async () => {
 const fetcher:typeof fetch=async url => String(url).includes("games.csv") ? new Response("season,week,game_type,game_id,home_team,away_team,home_score,away_score,result\n2026,15,REG,2026_15_CHI_BUF,BUF,CHI,,,\n") : new Response(null,{status:503});
 const result=await readLiveRoundScores(15,[],{},fetcher);
 assert.equal(result.receipt.source,"nflverse-fallback");
 assert.deepEqual(result.points,[]);
});
