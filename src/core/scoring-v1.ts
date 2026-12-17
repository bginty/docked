import { z } from "zod";
import {
  nrlStatisticsForVersion,
  isNrlEventVersion,
  usesAustralianRarity,
  nbaStats,
  isNbaWeeklyVersion,
  nbaRarityWeeklyVersion,
  nbaWeeklyWeights,
  nbaWeeklyBonuses,
} from "./additional-sport-statistics";
import { nflOffensiveStats, scoreNflOffense } from "./fantasy-nfl";
import { rarityConfiguration, rarityRule, type Rarity } from "./card-rarity";
import {
  nflPostgameStats,
  nflPostgameVersion,
  nflPostgameWeights,
  nflFutureVersions,
  isNflAlignedVersion,
} from "./nfl-postgame-policy";

export const sports = ["epl", "nfl", "afl"] as const;
export type Sport = (typeof sports)[number];
export type ScoringSport = Sport | "nrl" | "basketball";
const count = z.number().int().min(0).max(1000);
export const eplStats = z
  .object({
    regulationSeconds: z.number().int().min(0).max(5400),
    playedSeconds: z.number().int().min(0).max(8000),
    goals: count,
    assists: count,
    saves: count,
    penaltySaves: count,
    penaltiesMissed: count,
    yellowCards: z.number().int().min(0).max(2),
    dismissal: z.enum(["none", "straight-red", "second-yellow"]),
    ownGoals: count,
    concededOnPitch: count,
    onPitchEvidence: z.literal("ordered-events-verified"),
  })
  .strict()
  .superRefine((s, ctx) => {
    if (s.playedSeconds < s.regulationSeconds)
      ctx.addIssue({
        code: "custom",
        message: "Total played time cannot be shorter than regulation time",
      });
    if ((s.dismissal === "second-yellow") !== (s.yellowCards === 2))
      ctx.addIssue({
        code: "custom",
        message: "Second-yellow evidence must include exactly two yellows",
      });
    if (s.penaltySaves > s.saves)
      ctx.addIssue({
        code: "custom",
        message: "Penalty saves are included in total saves",
      });
  });
export const aflStats = z
  .object({
    kicks: count,
    handballs: count,
    marks: count,
    tackles: count,
    goals: count,
    behinds: count,
    hitouts: count,
    freesFor: count,
    freesAgainst: count,
  })
  .strict();
// Reuse Docked's existing individual-offence schema; no team-defence cards.
export const nflStats = nflOffensiveStats
  .extend({ offensiveFumbleRecoveryTouchdowns: count })
  .strict();
export type Part = { statistic: string; quantity: number; centipoints: number };
export type Rules = {
  lineupVersion?: string;
  rarityVersion?: string;
  sport: ScoringSport;
  version: string;
  title: string;
  beta: true;
  positions: string[];
  slots: { id: string; positions: string[] }[];
  weights: Record<string, number>;
  /** Complete units per fixture (e.g. 10 run metres), never rounded across games. */
  statisticGroups?: Record<string, number>;
  /** Derived per-game events; supported only by their explicit version. */
  bonuses?: { doubleDouble: number; tripleDouble: number };
  goal?: Record<string, number>;
  clean?: Record<string, number>;
  correctionHours: number;
  periodName: string;
  policy: string[];
};
const slots = (position: string, n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `${position}${i + 1}`,
    positions: [position],
  }));
export const rulesets: Record<Sport, Rules> = {
  epl: {
    sport: "epl",
    version: "docked-epl-beta-v1",
    title: "Docked EPL Scoring v1",
    beta: true,
    positions: ["GK", "DEF", "MID", "FWD"],
    slots: [
      ...slots("GK", 1),
      ...slots("DEF", 4),
      ...slots("MID", 4),
      ...slots("FWD", 2),
    ],
    weights: {
      shortAppearance: 100,
      fullAppearance: 200,
      assists: 300,
      savesPerThree: 100,
      penaltySaves: 500,
      penaltiesMissed: -200,
      yellowCards: -100,
      dismissal: -300,
      ownGoals: -200,
      concededPerTwo: -100,
    },
    goal: { GK: 600, DEF: 600, MID: 500, FWD: 400 },
    clean: { GK: 400, DEF: 400, MID: 100, FWD: 0 },
    correctionHours: 72,
    periodName: "gameweek",
    policy: [
      "Appearance: more than 0 and under 60 regulation minutes = 1; 60+ = 2 total. Added time does not count toward 60; goals and disciplinary events in added time count.",
      "Goals: GK/DEF 6, MID 5, FWD 4. Assists 3. Synthetic assists mean the final deliberate teammate touch directly creating a goal, excluding own-goal, rebound and materially deflected assists. A live adapter must document its provider definition before activation.",
      "Clean sheet: 60+ regulation minutes, no concession during verified on-pitch intervals, and no dismissal: GK/DEF 4, MID 1, FWD 0. Substituted players retain this if a goal is conceded after they leave. Dismissed players receive no clean-sheet points.",
      "GK saves: 1 per complete 3 (penalty saves included), plus 5 per penalty save. Penalty missed -2, own goal -2. GK/DEF lose 1 per complete 2 goals conceded while on pitch, including own goals. No post-dismissal concessions counted.",
      "Yellow -1; straight red -3 in addition to an earlier single yellow. A second-yellow dismissal replaces BOTH yellow penalties with one -3 dismissal penalty. This is a Docked choice, not exact FPL compatibility.",
      "On-pitch event order and substitution/dismissal boundaries must be verified; equal-minute unordered events are insufficient. No events or minutes are guessed from full-match team scores. No bonus ratings or tackle/interception points.",
    ],
  },
  nfl: {
    sport: "nfl",
    version: "docked-nfl-half-ppr-beta-v1",
    title: "Docked NFL Scoring v1 · half-PPR",
    beta: true,
    positions: ["QB", "RB", "WR", "TE"],
    slots: [
      ...slots("QB", 1),
      ...slots("RB", 2),
      ...slots("WR", 2),
      ...slots("TE", 1),
      { id: "FLEX1", positions: ["RB", "WR", "TE"] },
    ],
    weights: {
      passing_yards: 4,
      passing_touchdowns: 400,
      interceptions_thrown: -200,
      rushing_yards: 10,
      rushing_touchdowns: 600,
      receptions: 50,
      receiving_yards: 10,
      receiving_touchdowns: 600,
      fumbles_lost: -200,
      passing_two_point_conversions: 200,
      rushing_two_point_conversions: 200,
      receiving_two_point_conversions: 200,
      kickoff_return_touchdowns: 600,
      punt_return_touchdowns: 600,
      offensiveFumbleRecoveryTouchdowns: 600,
    },
    correctionHours: 96,
    periodName: "week",
    policy: [
      "Half-PPR: reception 0.5. Passing yards 0.04 each; passing TD 4; interception thrown -2. Rushing/receiving yards 0.1 each and TDs 6. Negative yards subtract proportionally; no yardage thresholds or bonuses.",
      "Fumble lost -2 (all phases, once). Passing, rushing or receiving two-point conversion 2 to the credited player. Kickoff/punt return TD and offensive fumble-recovery TD 6, only to the individual credited. No return-yard points; no double categorisation of the same TD.",
      "Seven active individual cards: QB, 2 RB, 2 WR, TE and RB/WR/TE FLEX. No kicker, team defence, IDP, bench substitution or captain multiplier in v1. Existing NFL scaffolding supports offensive individual cards only; live catalogue is not enabled.",
      "All overtime statistics count. Bye/confirmed did-not-play is an explicit confirmed zero, never a missing-feed zero. Week and fixture membership are frozen at lock. No cross-sport standings.",
    ],
  },
  afl: {
    sport: "afl",
    version: "docked-afl-events-beta-v1",
    title: "Docked AFL Scoring v1",
    beta: true,
    positions: ["DEF", "MID", "RUC", "FWD"],
    slots: [
      ...slots("DEF", 2),
      ...slots("MID", 3),
      ...slots("RUC", 1),
      ...slots("FWD", 2),
    ],
    weights: {
      kicks: 300,
      handballs: 200,
      marks: 300,
      tackles: 400,
      goals: 600,
      behinds: 100,
      hitouts: 100,
      freesFor: 100,
      freesAgainst: -300,
    },
    correctionHours: 72,
    periodName: "round",
    policy: [
      "Kick 3, handball 2, mark 3, tackle 4, goal 6, behind 1, hitout 1, free kick for 1, free kick against -3. Counts are additive: a mark, kick and goal scores 12. No proprietary player rating or normalisation.",
      "Compact Docked beta lineup: 2 DEF, 3 MID, 1 RUC, 2 FWD (8 active cards). This is a proposed Docked format, not AFL Fantasy's squad format. One locked position per card; no dual-position switching, emergencies or captain multipliers.",
      "Substitutes and partial appearances earn their actual events with no appearance/minimum-time bonus. Confirmed unused substitute/DNP/bye is zero. Missing statistics remain pending. Time-on-ground does not multiply scores.",
    ],
  },
};
export function scorePlayer(rules: Rules, position: string, raw: unknown) {
  if (isNbaWeeklyVersion(rules.version) && rules.sport !== "basketball")
    throw Error("NBA scoring version belongs to basketball only");
  if (!rules.positions.includes(position))
    throw Error("Invalid sport position");
  if (rules.bonuses && !isNbaWeeklyVersion(rules.version))
    throw Error("Unsupported bonus scoring version");
  let parts: Part[] = [];
  const add = (statistic: string, quantity: number, rate: number) =>
    parts.push({ statistic, quantity, centipoints: quantity * rate });
  if (rules.sport === "epl") {
    const s = eplStats.parse(raw),
      w = rules.weights;
    add(
      "Appearance",
      s.playedSeconds > 0 ? 1 : 0,
      s.regulationSeconds >= 3600 ? w.fullAppearance : w.shortAppearance,
    );
    add("Goals", s.goals, rules.goal![position]);
    add("Assists", s.assists, w.assists);
    add(
      "Clean sheet",
      s.regulationSeconds >= 3600 &&
        s.concededOnPitch === 0 &&
        s.dismissal === "none"
        ? 1
        : 0,
      rules.clean![position],
    );
    add(
      "Saves (groups of 3)",
      position === "GK" ? Math.floor(s.saves / 3) : 0,
      w.savesPerThree,
    );
    add(
      "Penalty saves",
      position === "GK" ? s.penaltySaves : 0,
      w.penaltySaves,
    );
    add("Penalties missed", s.penaltiesMissed, w.penaltiesMissed);
    add(
      "Yellow cards (excluding second-yellow dismissal)",
      s.dismissal === "second-yellow" ? 0 : s.yellowCards,
      w.yellowCards,
    );
    add("Dismissal", s.dismissal !== "none" ? 1 : 0, w.dismissal);
    add("Own goals", s.ownGoals, w.ownGoals);
    add(
      "Conceded on pitch (groups of 2)",
      ["GK", "DEF"].includes(position) ? Math.floor(s.concededOnPitch / 2) : 0,
      w.concededPerTwo,
    );
  } else if (
    rules.sport === "nfl" &&
    (rules.version === nflPostgameVersion || isNflAlignedVersion(rules.version))
  ) {
    if (
      JSON.stringify(Object.entries(rules.weights).sort()) !==
      JSON.stringify(Object.entries(nflPostgameWeights).sort())
    )
      throw Error("Frozen postgame test weights changed");
    for (const [key, value] of Object.entries(nflPostgameStats.parse(raw)))
      add(key, value, rules.weights[key]);
  } else if (rules.sport === "nfl") {
    const { offensiveFumbleRecoveryTouchdowns, ...s } = nflStats.parse(raw);
    const { offensiveFumbleRecoveryTouchdowns: rate, ...weights } =
      rules.weights;
    parts = scoreNflOffense(s, {
      sport: "nfl",
      version: rules.version,
      centipoints_per_unit: weights,
    }).breakdown;
    add(
      "offensiveFumbleRecoveryTouchdowns",
      offensiveFumbleRecoveryTouchdowns,
      rate,
    );
  } else if (rules.sport === "nrl" || rules.sport === "basketball") {
    const stats = (
      rules.sport === "nrl" ? nrlStatisticsForVersion(rules.version) : nbaStats
    ).parse(raw);
    if (
      isNrlEventVersion(rules.version) &&
      (rules.statisticGroups?.runMetres !== 10 ||
        rules.statisticGroups?.kickMetres !== 30 ||
        Object.keys(rules.statisticGroups).length !== 2)
    )
      throw Error("NRL event scoring requires frozen 10/30 metre groups");
    if (rules.statisticGroups && !isNrlEventVersion(rules.version))
      throw Error("Unsupported grouped scoring version");
    if (
      Object.keys(rules.weights).length !== Object.keys(stats).length ||
      Object.keys(stats).some((k) => !Object.hasOwn(rules.weights, k))
    )
      throw Error(
        "Explicit versioned scoring coefficients required; no default sport scoring",
      );
    for (const [key, value] of Object.entries(stats)) {
      const group = rules.statisticGroups?.[key];
      add(
        group ? `${key} (complete groups of ${group})` : key,
        group ? Math.floor(value / group) : value,
        rules.weights[key],
      );
    }
    if (isNbaWeeklyVersion(rules.version)) {
      if (
        rules.sport !== "basketball" ||
        (rules.version === nbaRarityWeeklyVersion
          ? rules.rarityVersion !== rarityConfiguration.version
          : !!rules.rarityVersion) ||
        JSON.stringify(Object.entries(rules.weights).sort()) !==
          JSON.stringify(Object.entries(nbaWeeklyWeights).sort()) ||
        JSON.stringify(Object.entries(rules.bonuses ?? {}).sort()) !==
          JSON.stringify(Object.entries(nbaWeeklyBonuses).sort())
      )
        throw Error("Frozen NBA weekly proposal changed");
      const s = nbaStats.parse(stats);
      const qualifying = [
        s.points,
        s.rebounds,
        s.assists,
        s.steals,
        s.blocks,
      ].filter((n) => n >= 10).length;
      add(
        "Double-double",
        qualifying >= 2 ? 1 : 0,
        nbaWeeklyBonuses.doubleDouble,
      );
      add(
        "Triple-double (additional)",
        qualifying >= 3 ? 1 : 0,
        nbaWeeklyBonuses.tripleDouble,
      );
    }
  } else {
    for (const [key, value] of Object.entries(aflStats.parse(raw)))
      add(key, value, rules.weights[key]);
  }
  if (parts.some((p) => !Number.isSafeInteger(p.centipoints)))
    throw Error("Invalid scoring coefficients");
  const centipoints = parts.reduce((n, p) => n + p.centipoints, 0);
  if (!Number.isSafeInteger(centipoints)) throw Error("Unsafe scoring total");
  return { centipoints, parts };
}
export const points = (cp: number) =>
  (cp / 100).toFixed(2).replace(/\.00$/, "");
export function nflPostgameTestRules(): Rules {
  return {
    ...structuredClone(rulesets.nfl),
    version: nflPostgameVersion,
    title: "NFL postgame testing · Full PPR",
    weights: { ...nflPostgameWeights },
    policy: [
      "Local/test postgame player performance only; no historical member points.",
      "Full PPR: reception 1; passing yards .04, TD 4, interception -2; rushing/receiving yards .1, TD 6; each credited two-point conversion 2.",
      "Fumbles lost -2 once per responsible player, preserving the approved penalty.",
      "Return touchdowns and offensive fumble-recovery touchdowns are not scored in this version. Existing versions still require and score them.",
    ],
  };
}
export type LockedCard = {
  cardId: string;
  playerId: string;
  position: string;
  /** Trusted, reviewed roster eligibility frozen at lock; never inferred from a name. */
  eligiblePositions?: string[];
  rarity?: Rarity;
  multiplierTenths?: number;
  rarityVersion?: string;
};
export function nflRarityRules(): Rules {
  return {
    ...structuredClone(rulesets.nfl),
    version: "docked-nfl-rarity-test-v1",
    title: "Docked NFL · lifetime rarity scoring (TEST)",
    rarityVersion: rarityConfiguration.version,
    policy: [
      ...rulesets.nfl.policy,
      "For this version only: complete player base points × locked card multiplier, including negative totals. Round once per player/round to 0.01 points, half-up (ties away from zero). No change to earlier competitions.",
    ],
  };
}
/** New periods only: saved v1 objects and historical calculations are never rewritten. */
export function nflAlignedRules(base: Rules = rulesets.nfl): Rules {
  return {
    ...structuredClone(base),
    version: base.rarityVersion
      ? nflFutureVersions.rarity
      : nflFutureVersions.base,
    title: "Docked NFL · Full PPR",
    weights: { ...nflPostgameWeights },
    policy: [
      "Base player points follow the Full-PPR game-log scoring configuration. Each reception earns 1 point. See the scoring table for every category.",
      "Return touchdowns and offensive fumble-recovery touchdowns are outside this scoring configuration. Missing required statistics remain unavailable, never a guessed zero.",
      "Seven active cards: QB, 2 RB, 2 WR, TE and RB/WR/TE FLEX. Existing salary, eligibility and lock rules apply.",
      rulesets.nfl.policy[3],
      ...(base.rarityVersion ? [nflRarityRules().policy.at(-1)!] : []),
    ],
  };
}
export function nflFutureRarityRules() {
  return nflAlignedRules(nflRarityRules());
}
export function lockRarity(rules: Rules, card: LockedCard) {
  if (!rules.rarityVersion) return {};
  if (
    rules.rarityVersion !== rarityConfiguration.version ||
    (rules.sport !== "nfl" &&
      !usesAustralianRarity(rules.sport, rules.version) &&
      !(
        rules.sport === "basketball" && rules.version === nbaRarityWeeklyVersion
      )) ||
    !card.rarity
  )
    throw Error("Unsupported rarity scoring rules");
  const multiplierTenths = rarityRule(card.rarity).multiplierTenths;
  return {
    rarity: card.rarity,
    multiplierTenths,
    rarityVersion: rules.rarityVersion,
  };
}
export function usesPositionList(rules: Rules) {
  return isNbaWeeklyVersion(rules.version) ||
    (usesAustralianRarity(rules.sport, rules.version) &&
      rules.lineupVersion === "dynasty-2027-dpp-v1-" + rules.sport);
}
export function validateLineup(rules: Rules, cards: LockedCard[]) {
  if (
    usesPositionList(rules) &&
    cards.some(
      (c) =>
        c.eligiblePositions &&
        (!c.eligiblePositions.length ||
          !c.eligiblePositions.includes(c.position) ||
          c.eligiblePositions.some((p) => !rules.positions.includes(p)) ||
          new Set(c.eligiblePositions).size !== c.eligiblePositions.length),
    )
  )
    throw Error(isNbaWeeklyVersion(rules.version) ? "Invalid verified NBA eligibility" : "Invalid verified eligibility");
  if (rules.rarityVersion)
    for (const card of cards) {
      const expected = lockRarity(rules, card);
      if (
        card.multiplierTenths !== expected.multiplierTenths ||
        card.rarityVersion !== rules.rarityVersion
      )
        throw Error("Invalid locked rarity snapshot");
    }
  if (
    cards.length !== rules.slots.length ||
    new Set(cards.map((c) => c.cardId)).size !== cards.length ||
    new Set(cards.map((c) => c.playerId)).size !== cards.length
  )
    throw Error("Invalid lineup size or duplicates");
  const matched = new Map<number, number>();
  const place = (card: number, visited: Set<number>): boolean => {
    for (let slot = 0; slot < rules.slots.length; slot++) {
      if (
        visited.has(slot) ||
        !(
          usesPositionList(rules)
            ? (cards[card].eligiblePositions ?? [cards[card].position])
            : [cards[card].position]
        ).some((p) => rules.slots[slot].positions.includes(p))
      )
        continue;
      visited.add(slot);
      const previous = matched.get(slot);
      if (previous === undefined || place(previous, visited)) {
        matched.set(slot, card);
        return true;
      }
    }
    return false;
  };
  if (cards.some((_, i) => !place(i, new Set())))
    throw Error("Invalid lineup positions");
}
