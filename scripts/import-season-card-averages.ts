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
const [input, output, catalogue = "private-data/season-template-ids.json"] =
  process.argv.slice(2);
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
  readFileSync(catalogue, "utf8"),
);
const known = new Set(roster.map((r) => r.sport + ":" + r.player_id));
assert(rows.length > 0, "Empty season file");
const season = z.coerce.number().int().positive().parse(rows[0].season);
const aflClassicSource =
  "AFL Tables 2026 home-and-away totals; AFL Fantasy Classic scoring weights";
const replacing = new Set<SummarySport>();
for (const d of publication.datasets) {
  if (!rows.some((r) => r.sport === d.sport)) continue;
  assert(season >= d.season, "A historical file cannot replace a newer season");
  if (d.season !== season) {
    replacing.add(d.sport);
    d.players = {};
    d.season = season;
    d.sourceReference = "";
    d.publicDisplayApproval =
      "Founder-requested offline season statistics update; sources credited on /roster-sources";
  } else if (
    d.sport === "afl" &&
    season === 2026 &&
    d.sourceReference ===
      "AFL Tables 2026 totals less 11 finals; Docked AFL event weights v2" &&
    rows.some((r) => r.sport === "afl" && r.source_reference.trim() === aflClassicSource)
  ) {
    // A change of scoring basis must replace every published score together.
    const scored = new Set(
      rows.filter((r) => r.sport === "afl" && r.average_score.trim())
        .map((r) => r.player_id.toLowerCase()),
    );
    assert(
      Object.keys(d.players).every((id) => scored.has(id)),
      "Missing a previously scored AFL player",
    );
    replacing.add(d.sport);
    d.sourceReference = aflClassicSource;
  }
}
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
  assert.equal(r.season, String(season), "Mixed seasons in one snapshot");
  assert(!seen.has(sport + ":" + id), "Repeated player");
  seen.add(sport + ":" + id);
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
    season,
    sourceReference: r.source_reference.trim(),
    publicDisplayApproval: "Founder-confirmed one-time season publication",
    players: {},
  };
  if (!prior) publication.datasets.push(d);
  if (!d.sourceReference && replacing.has(sport))
    d.sourceReference = r.source_reference.trim();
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
for (const member of roster) {
  if (replacing.has(member.sport as SummarySport))
    assert(
      seen.has(member.sport + ":" + member.player_id),
      "Season replacement requires every catalogue identity for that sport",
    );
}
indexSeasonSummaries(publication);
writeFileSync(output, JSON.stringify(publication, null, 2) + "\n", {
  flag: "wx",
});
console.log("Validated", rows.length, "roster rows. Wrote review file", output);
