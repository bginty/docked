import assert from "node:assert/strict";
import test from "node:test";
import {
  readRoundScores,
  roundGames,
} from "../../src/server/gridiron-score-source";
import { nflverseRequiredColumns } from "../../src/core/postgame-nflverse";

const header =
  "season,week,game_type,game_id,home_team,away_team,home_score,away_score,result";
const final = "2026,13,REG,2026_13_MIN_SEA,SEA,MIN,24,17,7";
const pending = "2026,13,REG,2026_13_DAL_NE,NE,DAL,,,";
const target = {
  wk: 13,
  player: "docked-id",
  provider: "00-0000001",
  pos: "QB",
};
function csv(game: string) {
  const row: Record<string, string> = {
    season: "2026",
    week: "13",
    season_type: "REG",
    player_id: target.provider,
    game_id: game,
    position: "QB",
    passing_yards: "100",
    team: "SEA",
    opponent_team: "MIN",
  };
  return [
    nflverseRequiredColumns.join(","),
    nflverseRequiredColumns.map((k) => row[k] ?? "0").join(","),
  ].join("\n");
}
test("only completed schedule results count, including a tie; ambiguous records fail closed", () => {
  assert.equal(
    roundGames([header, pending, final].join("\n"), 13).finals.size,
    1,
  );
  assert.equal(
    roundGames(header + "\n" + final.replace("24,17,7", "14,14,0"), 13).finals
      .size,
    1,
  );
  assert.throws(
    () => roundGames(header + "\n" + final.replace("24,17,7", "24,17,1"), 13),
    /Invalid published/,
  );
  assert.throws(
    () => roundGames([header, final, final].join("\n"), 13),
    /Invalid round/,
  );
});
test("manual check skips player downloads before final results; unchanged data and late corrections are scoped to the current final games", async () => {
  let schedule = header + "\n" + pending,
    requests = 0,
    game = "2026_13_MIN_SEA",
    sentTag: string | null = null;
  const read: typeof fetch = async (url, options) => {
    requests++;
    if (String(url).includes("games.csv")) return new Response(schedule);
    sentTag = new Headers(options?.headers).get("if-none-match");
    return sentTag
      ? new Response(null, { status: 304 })
      : new Response(csv(game), {
          headers: { "content-type": "text/csv", etag: "weekly-1" },
        });
  };
  assert.equal(
    (await readRoundScores(13, [target], {}, read)).points.length,
    0,
  );
  assert.equal(requests, 1);
  schedule = [header, final, pending].join("\n");
  const first = await readRoundScores(13, [target], {}, read);
  assert.equal(first.points[0].base, 400);
  assert.deepEqual(first.points[0].parts, [{ statistic: "passing_yards", quantity: 100, centipoints: 400 }]);
  const { etag, sourceHash } = first.receipt;
  assert.ok(etag && sourceHash);
  const prev = { ...first.receipt, etag, sourceHash };
  const again = await readRoundScores(13, [target], prev, read);
  assert.equal(again.points.length, 0);
  assert.equal(again.receipt.scored, 1);
  assert.equal(sentTag, "weekly-1");
  game = "2026_13_DAL_NE";
  assert.equal(
    (await readRoundScores(13, [target], {}, read)).points.length,
    0,
  );
  schedule = schedule.replace("NE,DAL,,,", "NE,DAL,24,21,3");
  assert.equal(
    (await readRoundScores(13, [target], prev, read)).points.length,
    1,
  );
  assert.equal(sentTag, null);
});
