// Merge one offline season CSV into a review file. Blank cells leave existing values intact.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { parseStatisticsCsv } from "../src/core/postgame-nflverse";
import {
  seasonStatistics,
  type SummarySport,
} from "../src/core/season-card-summary";
import { indexSeasonSummaries } from "../src/server/published-player-averages";
type Entry = {
  averageScore?: number;
  baseCentipoints?: number;
  finalAppearances?: number;
  stats?: Record<string, number>;
};
type Dataset = {
  sport: SummarySport;
  season: number;
  sourceReference: string;
  publicDisplayApproval: string;
  players: Record<string, Entry>;
};
const [input, output] = process.argv.slice(2);
assert(input && output, "Pass one CSV and a new output JSON path");
const publication = JSON.parse(
  readFileSync("config/public-player-averages.json", "utf8"),
) as { datasets: Dataset[] };
const stats = [
  ...new Set(Object.values(seasonStatistics).flatMap(Object.keys)),
];
const columns = [
  "sport",
  "season",
  "player_id",
  "average_score",
  "source_reference",
];
const rows = parseStatisticsCsv(
  readFileSync(input, "utf8").replace(/^\uFEFF/, ""),
  {
    columns,
    optionalColumns: ["appearances", ...stats],
    maxChars: 6_000_000,
    maxColumns: 100,
    maxRows: 10000,
  },
);
const roster: { sport: string; player_id: string }[] = JSON.parse(
  readFileSync("private-data/season-template-ids.json", "utf8"),
);
const known = new Set(roster.map((r) => r.sport + ":" + r.player_id));
const seen = new Set<string>();
function numeric(value: string) {
  assert(/^-?\d+(\.\d+)?$/.test(value), "Invalid numeric cell");
  return z.number().parse(Number(value));
}
for (const r of rows) {
  const sport = z.enum(["afl", "nrl", "nfl"]).parse(r.sport),
    id = z.uuid().parse(r.player_id.toLowerCase());
  assert(
    known.has(sport + ":" + id),
    "Player is absent from the verified catalogue",
  );
  assert.equal(r.season, "2025");
  assert(!seen.has(sport + id), "Repeated player");
  seen.add(sport + id);
  const values = Object.fromEntries(
    stats.filter((k) => r[k]?.trim()).map((k) => [k, numeric(r[k].trim())]),
  );
  if (
    !r.average_score.trim() &&
    !Object.keys(values).length &&
    !r.appearances?.trim()
  )
    continue;
  const prior = publication.datasets.find((d) => d.sport === sport);
  const current = prior?.players[id];
  assert(r.source_reference.trim(), "A populated row needs a source reference");
  for (const k of Object.keys(values))
    assert(
      Object.hasOwn(seasonStatistics[sport], k),
      "Mismatched statistic " + k,
    );
  const score = r.average_score.trim()
    ? numeric(r.average_score.trim())
    : (current?.averageScore ??
      (current?.baseCentipoints !== undefined && current.finalAppearances
        ? Math.round(current.baseCentipoints / current.finalAppearances) / 100
        : undefined));
  assert(score !== undefined, "A new player needs a season average score");
  const games = r.appearances?.trim()
    ? z.number().int().positive().parse(numeric(r.appearances.trim()))
    : current?.finalAppearances;
  const d = prior ?? {
    sport,
    season: 2025,
    sourceReference: r.source_reference.trim(),
    publicDisplayApproval: "Founder-confirmed one-time season publication",
    players: {},
  };
  if (!prior) publication.datasets.push(d);
  assert.equal(
    d.sourceReference,
    r.source_reference.trim(),
    "Review mixed sources before combining a sport",
  );
  const numbersUnchanged =
    current?.baseCentipoints !== undefined &&
    games === current.finalAppearances &&
    games &&
    Math.round(current.baseCentipoints / games) / 100 === score;
  d.players[id] = numbersUnchanged
    ? { ...current, stats: { ...current.stats, ...values } }
    : {
        averageScore: score,
        finalAppearances: games,
        stats: { ...current?.stats, ...values },
      };
}
indexSeasonSummaries(publication);
writeFileSync(output, JSON.stringify(publication, null, 2) + "\n", {
  flag: "wx",
});
console.log("Validated", rows.length, "roster rows. Wrote review file", output);
