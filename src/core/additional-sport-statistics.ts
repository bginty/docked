import { z } from "zod";
const count = z.number().int().min(0).max(10000);
/** Normalised event contracts, not provider-specific keys or scoring weights. */
export const nrlStats = z
  .object({
    tries: count,
    tryAssists: count,
    runMetres: count,
    lineBreaks: count,
    tackleBreaks: count,
    tackles: count,
    missedTackles: count,
    offloads: count,
    errors: count,
    goals: count,
  })
  .strict();
export const nbaStats = z
  .object({
    points: count,
    rebounds: count,
    assists: count,
    steals: count,
    blocks: count,
    turnovers: count,
    threePointers: count,
  })
  .strict();

// Versioned separately: never reinterpret historical generic `offloads` or
// per-metre coefficients as the new published event model.
export const nrlEventVersion = "docked-nrl-events-v1";
export const australianRarityVersions = {
  afl: "docked-afl-22-events-rarity-v2",
  nrl: "docked-nrl-events-rarity-v2",
} as const;
export function usesAustralianRarity(sport: string, version?: string) {
  return (sport === "afl" || sport === "nrl") && version === australianRarityVersions[sport];
}
export const isNrlEventVersion = (version?: string) =>
  version === nrlEventVersion || version === australianRarityVersions.nrl;
export const nbaEventVersion = "docked-nba-events-v1";
/** PROPOSED, isolated only. Never reinterpret an earlier NBA rules snapshot. */
export const nbaWeeklyVersion = "docked-nba-weekly-proposal-v1";
export const nbaRarityWeeklyVersion = "docked-nba-weekly-rarity-v2";
export const isNbaWeeklyVersion = (version: string) =>
  version === nbaWeeklyVersion || version === nbaRarityWeeklyVersion;
export const nbaWeeklyWeights = Object.freeze({
  points: 100,
  rebounds: 120,
  assists: 150,
  steals: 300,
  blocks: 300,
  turnovers: -100,
  threePointers: 0,
});
export const nbaWeeklyBonuses = Object.freeze({
  doubleDouble: 150,
  tripleDouble: 300,
});
export const nrlEventStats = z
  .object({
    tries: count,
    goals: count,
    fieldGoals: count,
    tryAssists: count,
    lineBreaks: count,
    lineBreakAssists: count,
    tackles: count,
    tackleBreaks: count,
    missedTackles: count,
    offloadsToHand: count,
    offloadsToGround: count,
    errors: count,
    fortyTwenties: count,
    twentyForties: count,
    runMetres: count,
    kickMetres: count,
    penaltiesConceded: count,
    sixAgainInfringements: count,
    sinBins: count,
    sendOffs: count,
    trySaves: count,
    kicksDefused: count,
    forcedDropouts: count,
    turnovers: count,
    escapesInGoal: count,
  })
  .strict();
export function nrlStatisticsForVersion(version?: string) {
  return isNrlEventVersion(version) ? nrlEventStats : nrlStats;
}
