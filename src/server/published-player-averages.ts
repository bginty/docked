import { z } from "zod";
import publication from "../../config/public-player-averages.json";

// One reviewed season per sport. Totals exclude DNPs and incomplete games.
// Only public-display scores belong here; beta history and card rarity are unrelated.
const dataset = z
  .object({
    sport: z.enum(["nfl", "afl", "nrl"]),
    season: z.number().int().positive(),
    sourceReference: z.string().min(1),
    publicDisplayApproval: z.string().min(1),
    players: z.record(
      z.uuid(),
      z
        .object({
          baseCentipoints: z.number().int(),
          finalAppearances: z.number().int().positive(),
        })
        .strict(),
    ),
  })
  .strict();
export function indexPublishedAverages(input: unknown) {
  const { datasets } = z
    .object({ datasets: z.array(dataset) })
    .strict()
    .parse(input);
  const bySport = new Map<string, Record<string, number>>();
  for (const d of datasets) {
    if (bySport.has(d.sport)) throw Error("Conflicting score publications");
    bySport.set(
      d.sport,
      Object.fromEntries(
        Object.entries(d.players).map(([id, p]) => [
          id,
          Math.round(p.baseCentipoints / p.finalAppearances) / 100,
        ]),
      ),
    );
  }
  return bySport;
}
const scores = indexPublishedAverages(publication);
export function publishedAverages(sport: string): Record<string, number> {
  return scores.get(sport) ?? {};
}
