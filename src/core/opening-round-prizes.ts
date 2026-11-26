import type { PublicSport } from "./public-customer";

export const openingPrizeSeason = 2027;
export const openingPrizeRound = 1;

type Placement = { first: number; last: number; aud: number; packs: number };
type FormatPrizes = {
  format: "All Star" | "Traditional";
  tier: "Premium" | "Standard";
  cardsPerPack: 9;
  placements: readonly Placement[];
};

// Separate placements and prize pools for each league. AUD amounts are whole dollars.
const schedule: readonly FormatPrizes[] = [
  {
    format: "All Star",
    tier: "Premium",
    cardsPerPack: 9,
    placements: [
      { first: 1, last: 1, aud: 3500, packs: 0 },
      { first: 2, last: 2, aud: 500, packs: 5 },
      { first: 3, last: 5, aud: 0, packs: 5 },
    ],
  },
  {
    format: "Traditional",
    tier: "Standard",
    cardsPerPack: 9,
    placements: [
      { first: 1, last: 1, aud: 2500, packs: 0 },
      { first: 2, last: 2, aud: 0, packs: 5 },
      { first: 3, last: 5, aud: 0, packs: 5 },
    ],
  },
];

export function openingRoundPrizes(
  sport: PublicSport,
  season: number,
  round: number,
) {
  return (sport === "afl" || sport === "nrl") &&
    season === openingPrizeSeason &&
    round === openingPrizeRound
    ? schedule
    : [];
}
