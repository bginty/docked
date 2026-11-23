import { z } from "zod";
import publication from "../../config/public-player-averages.json";
import {
  seasonStatistics,
  type SeasonCardSummary,
} from "../core/season-card-summary";

const stats = z.record(z.string(), z.number()).optional();
const player = z.union([
  z
    .object({
      baseCentipoints: z.number().int(),
      finalAppearances: z.number().int().positive(),
      stats,
    })
    .strict(),
  z
    .object({
      averageScore: z.number(),
      finalAppearances: z.number().int().positive().optional(),
      stats,
    })
    .strict(),
]);
const dataset = z
  .object({
    sport: z.enum(["nfl", "afl", "nrl"]),
    season: z.number().int().positive(),
    sourceReference: z.string().min(1),
    publicDisplayApproval: z.string().min(1),
    players: z.record(z.uuid(), player),
  })
  .strict();

export function indexSeasonSummaries(input: unknown) {
  const { datasets } = z
    .object({ datasets: z.array(dataset) })
    .strict()
    .parse(input);
  const bySport = new Map<string, Record<string, SeasonCardSummary>>();
  for (const d of datasets) {
    if (bySport.has(d.sport)) throw Error("Conflicting score publications");
    const summaries: Record<string, SeasonCardSummary> = {};
    for (const [id, p] of Object.entries(d.players)) {
      for (const key of Object.keys(p.stats ?? {}))
        if (!Object.hasOwn(seasonStatistics[d.sport], key))
          throw Error("Unknown statistic for " + d.sport + ": " + key);
      const averageScore =
        "averageScore" in p
          ? p.averageScore
          : Math.round(p.baseCentipoints / p.finalAppearances) / 100;
      summaries[id] = {
        season: d.season,
        averageScore,
        games: p.finalAppearances ?? null,
        stats: p.stats ?? {},
      };
    }
    bySport.set(d.sport, summaries);
  }
  return bySport;
}
function scoresFrom(summaries: ReturnType<typeof indexSeasonSummaries>) {
  return new Map(
    [...summaries].map(([sport, players]) => [
      sport,
      Object.fromEntries(
        Object.entries(players).map(([id, summary]) => [
          id,
          summary.averageScore,
        ]),
      ),
    ]),
  );
}
export function indexPublishedAverages(input: unknown) {
  return scoresFrom(indexSeasonSummaries(input));
}
const summaries = indexSeasonSummaries(publication);
const scores = scoresFrom(summaries);
export function publishedAverages(sport: string): Record<string, number> {
  return scores.get(sport) ?? {};
}
export function publishedCardSummary(sport: string, id: string) {
  const players = summaries.get(sport);
  return players && Object.hasOwn(players, id) ? players[id] : null;
}
