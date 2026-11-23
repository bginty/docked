// Offline release builder. Input files are named in the public source notice.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  parseStatisticsCsv,
  nflverseFields,
} from "../src/core/postgame-nflverse";
import { nflPostgameWeights } from "../src/core/nfl-postgame-policy";
const statFields = {
  passing_attempts: "attempts",
  passing_completions: "completions",
  rushing_attempts: "carries",
  ...nflverseFields,
  receiving_targets: "targets",
};
const [dir] = process.argv.slice(2);
assert(dir, "Pass the directory containing the reconciled 2025 inputs");
const read = (name: string) => readFileSync(join(dir, name), "utf8");
const csv = (name: string) =>
  parseStatisticsCsv(read(name), {
    columns: [
      "player_id",
      "season",
      "season_type",
      ...(name.includes("_week_") ? ["game_id"] : []),
      ...Object.values(statFields),
    ],
    maxChars: 20_000_000,
    maxRows: 50_000,
    maxColumns: 250,
  });
const integer = (s: string) => {
  assert(/^-?\d+$/.test(s), "Incomplete scoring field");
  return Number(s);
};
const score = (row: Record<string, string>) =>
  Object.entries(nflPostgameWeights).reduce(
    (sum, [key, weight]) =>
      sum +
      integer(row[nflverseFields[key as keyof typeof nflverseFields]]) * weight,
    0,
  );
const weekly = new Map<string, Map<string, number>>();
const games = new Set<string>();
for (const r of csv("stats_player_week_2025.csv").filter(
  (r) => r.season_type === "REG",
)) {
  assert.equal(r.season, "2025");
  const byGame = weekly.get(r.player_id) ?? new Map<string, number>();
  assert(!byGame.has(r.game_id));
  byGame.set(r.game_id, score(r));
  weekly.set(r.player_id, byGame);
  games.add(r.game_id);
}
assert.equal(games.size, 272);
const appearances: Record<string, string[]> = JSON.parse(
  read("2025-appearances.private.json"),
);
const catalogue: { player_id: string; upstream: string; position: string }[] =
  JSON.parse(read("score-player-ids.json"));
const eligible = new Map(
  catalogue
    .filter((c) => ["QB", "RB", "TE", "WR"].includes(c.position))
    .map((c) => [c.upstream, c.player_id]),
);
const players: Record<
  string,
  {
    baseCentipoints: number;
    finalAppearances: number;
    stats: Record<string, number>;
  }
> = {};
const statKeys = [
  "passing_yards",
  "passing_attempts",
  "passing_completions",
  "rushing_attempts",
  "passing_touchdowns",
  "interceptions_thrown",
  "rushing_yards",
  "rushing_touchdowns",
  "receptions",
  "receiving_targets",
  "receiving_yards",
  "receiving_touchdowns",
] as const;
const lines = [
  [
    "gsis_id",
    "season",
    "regular_season_appearances",
    "base_centipoints",
    ...statKeys.map((k) => "avg_" + k),
  ].join(","),
];
for (const r of csv("stats_player_reg_2025.csv").filter(
  (r) => r.season_type === "REG",
)) {
  assert.equal(r.season, "2025");
  const id = eligible.get(r.player_id),
    appeared = appearances[r.player_id];
  if (!id || !appeared?.length) continue;
  assert(!players[id]);
  assert.equal(new Set(appeared).size, appeared.length);
  assert(appeared.every((g) => games.has(g)));
  const w = weekly.get(r.player_id);
  assert(w && [...w.keys()].every((g) => appeared.includes(g)));
  const total = score(r);
  assert.equal(
    total,
    [...w.values()].reduce((a, b) => a + b, 0),
  );
  const stats = Object.fromEntries(
    statKeys.map((key) => [
      key,
      Math.round((integer(r[statFields[key]]) * 100) / appeared.length) / 100,
    ]),
  );
  players[id] = {
    baseCentipoints: total,
    finalAppearances: appeared.length,
    stats,
  };
  lines.push(
    [
      r.player_id,
      "2025",
      appeared.length,
      total,
      ...statKeys.map((k) => stats[k]),
    ].join(","),
  );
}
assert(Object.keys(players).length > 0);
mkdirSync("public/data/season-averages", { recursive: true });
writeFileSync(
  "public/data/season-averages/nfl-2025.csv",
  lines.join("\n") + "\n",
);
writeFileSync(
  "config/public-player-averages.json",
  JSON.stringify(
    {
      datasets: [
        ...JSON.parse(
          readFileSync("config/public-player-averages.json", "utf8"),
        ).datasets.filter((d: { sport: string }) => d.sport !== "nfl"),
        {
          sport: "nfl",
          season: 2025,
          sourceReference: "/roster-sources#season-averages",
          publicDisplayApproval:
            "nflverse CC BY 4.0 and FTN Data via nflverse CC BY-SA 4.0; attributed, downloadable 2025 adaptation under CC BY-SA 4.0",
          players,
        },
      ],
    },
    null,
    2,
  ) + "\n",
);
console.log("Published eligible player rows", Object.keys(players).length);
