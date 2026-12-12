import type { PrizeItem } from "./prize-schedules";
import type { PublicSport } from "./public-customer";

export const openingPrizeSeason = 2027;
export const openingPrizeRound = 1;

export type PrizePeriod = "opening" | "weekly" | "season";
type PackTier = "Premium" | "Standard";
type Placement = { first: number; last: number; aud: number; packs: number; tier?: PackTier; cardsPerPack?: 3 | 9 };
type FormatPrizes = {
  format: "All Star" | "Traditional" | "Core Only";
  tier: PackTier;
  cardsPerPack: 9;
  placements: readonly Placement[];
};

// Separate placements and prize pools for each league. AUD amounts are whole dollars.
const schedule: readonly (Omit<FormatPrizes, "placements"> &
  Record<PrizePeriod, readonly Placement[]>)[] = [
  {
    format: "All Star",
    tier: "Premium",
    cardsPerPack: 9,
    opening: [
      { first: 1, last: 1, aud: 3500, packs: 0 },
      { first: 2, last: 2, aud: 500, packs: 5 },
      { first: 3, last: 5, aud: 0, packs: 5 },
    ],
    weekly: [
      { first: 1, last: 1, aud: 750, packs: 5 },
      { first: 2, last: 2, aud: 300, packs: 2 },
      { first: 3, last: 5, aud: 0, packs: 1 },
    ],
    season: [
      { first: 1, last: 1, aud: 5000, packs: 0 },
      { first: 2, last: 2, aud: 750, packs: 0 },
      { first: 3, last: 3, aud: 500, packs: 0 },
    ],
  },
  {
    format: "Traditional",
    tier: "Standard",
    cardsPerPack: 9,
    opening: [
      { first: 1, last: 1, aud: 2500, packs: 0 },
      { first: 2, last: 2, aud: 250, packs: 5 },
      { first: 3, last: 5, aud: 0, packs: 5 },
    ],
    weekly: [
      { first: 1, last: 1, aud: 250, packs: 5 },
      { first: 2, last: 2, aud: 100, packs: 5 },
      { first: 3, last: 5, aud: 0, packs: 3 },
    ],
    season: [
      { first: 1, last: 1, aud: 1500, packs: 0 },
      { first: 2, last: 2, aud: 250, packs: 0 },
      { first: 3, last: 3, aud: 150, packs: 0 },
    ],
  },
];

const coreWeekly: FormatPrizes = {
  format: "Core Only", tier: "Standard", cardsPerPack: 9,
  placements: [
    { first: 1, last: 1, aud: 0, packs: 1, tier: "Premium", cardsPerPack: 3 },
    { first: 2, last: 2, aud: 0, packs: 1, tier: "Standard", cardsPerPack: 9 },
    { first: 3, last: 5, aud: 0, packs: 1, tier: "Standard", cardsPerPack: 3 },
  ],
};

export function coreWeeklyItems(sport: "afl" | "nrl"): PrizeItem[] {
  return coreWeekly.placements.map(row => {
    const tier = row.tier ?? coreWeekly.tier;
    const count = row.cardsPerPack ?? coreWeekly.cardsPerPack;
    return { from: row.first, to: row.last, type: "pack", amount: row.packs,
      description: `${tier} ${count}-card pack`, productVersion: `${tier.toLowerCase()}-${count}-${sport}-real-roster-beta-v1` };
  });
}

export function prizesForPeriod(
  sport: PublicSport,
  season: number,
  period: PrizePeriod,
): FormatPrizes[] {
  if ((sport !== "afl" && sport !== "nrl") || season !== openingPrizeSeason) return [];
  const groups = schedule.map((group) => ({
    format: group.format,
    tier: group.tier,
    cardsPerPack: group.cardsPerPack,
    placements: group[period],
  }));
  return period === "season" ? groups : [...groups, coreWeekly];
}

export function openingRoundPrizes(
  sport: PublicSport,
  season: number,
  round: number,
) {
  return round === openingPrizeRound
    ? prizesForPeriod(sport, season, "opening")
    : [];
}
