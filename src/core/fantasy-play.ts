import { customerSportNames } from "./customer-sports";
import type { FantasyCard, FantasyCompetition, FantasyState } from "./fantasy";

// These are the existing Docked football rules, not an imported FPL squad.
export const footballFormation = { GK: 1, DEF: 4, MID: 4, FWD: 2 };
export const fantasySports = [
  { id: "football", name: "Football", ready: true },
  { id: "afl", name: customerSportNames.afl, ready: false },
  { id: "nfl", name: customerSportNames.nfl, ready: true },
  { id: "basketball", name: "Basketball", ready: false },
] as const;
export function formationFor(
  comp?: FantasyCompetition,
): Record<string, number> | null {
  if (comp?.sport === "nfl" && comp.rules.postgame === true)
    return { QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 1 };
  if (!comp || (comp.sport && comp.sport !== "football")) return null;
  const positions = comp.rules.positions ?? footballFormation;
  if (!positions || typeof positions !== "object" || Array.isArray(positions))
    return null;
  const entries = Object.entries(positions);
  if (
    !entries.length ||
    entries.some(
      ([p, n]) =>
        !Object.hasOwn(footballFormation, p) ||
        typeof n !== "number" ||
        !Number.isInteger(n) ||
        n < 0 ||
        n > 11,
    ) ||
    entries.reduce((n, [, v]) => n + Number(v), 0) !== 11
  )
    return null;
  return Object.fromEntries(entries) as Record<string, number>;
}
export function lineupIssues(
  cards: FantasyCard[],
  ids: string[],
  comp: FantasyCompetition,
  owner: string,
) {
  const formation = formationFor(comp);
  if (!formation) return ["This sport’s approved formation is unavailable."];
  const picked = ids.map((id) => cards.find((c) => c.id === id));
  const issues: string[] = [];
  const size = comp.sport === "nfl" ? 7 : 11;
  if (ids.length !== size)
    issues.push(`Select ${size} players (${ids.length} selected).`);
  if (new Set(ids).size !== ids.length)
    issues.push("Each card can appear only once.");
  if (
    picked.some(
      (c) =>
        !c ||
        c.owner_id !== owner ||
        c.sport !== (comp.sport ?? "football") ||
        !competitionCardEligible(c, comp) ||
        (comp.sport === "nfl" &&
          !["QB", "RB", "WR", "TE"].includes(c.position)) ||
        (Array.isArray(comp.rules.tiers) &&
          !comp.rules.tiers.includes(c.tier)) ||
        ["retired", "delisted", "unavailable"].includes(c.status),
    )
  )
    issues.push("Use owned, eligible cards from this sport and season.");
  if (
    !comp.rules.duplicates &&
    new Set(picked.map((c) => c && competitionPlayerId(c, comp))).size !==
      picked.length
  )
    issues.push("Only one card per player is allowed.");
  for (const [position, count] of Object.entries(formation))
    if (
      position !== "FLEX" &&
      (comp.sport === "nfl" && position !== "QB"
        ? picked.filter((c) => c?.position === position).length < count
        : picked.filter((c) => c?.position === position).length !== count)
    )
      issues.push(`${position}: select ${count}.`);
  for (const [tier, max] of Object.entries(
    (comp.rules.tier_max ?? {}) as Record<string, number>,
  ))
    if (picked.filter((c) => c?.tier === tier).length > max)
      issues.push(`${tier}: maximum ${max}.`);
  if (
    picked.filter((c) => c?.tier === "CORE").length <
    Number(comp.rules.core_min ?? 0)
  )
    issues.push(`At least ${comp.rules.core_min} CORE cards required.`);
  if (
    picked.filter((c) => c?.kind === "first_year").length <
    Number(comp.rules.first_year_min ?? 0)
  )
    issues.push(
      `At least ${comp.rules.first_year_min} First Year cards required.`,
    );
  return issues;
}
export function eligibleForPosition(
  card: FantasyCard,
  position: string,
  comp: FantasyCompetition,
  owner: string,
  selected: FantasyCard[],
  replacing?: string,
) {
  return (
    card.owner_id === owner &&
    (card.position === position ||
      (position === "FLEX" && ["RB", "WR", "TE"].includes(card.position))) &&
    card.sport === (comp.sport ?? "football") &&
    competitionCardEligible(card, comp) &&
    !card.listed &&
    (!Array.isArray(comp.rules.tiers) ||
      comp.rules.tiers.includes(card.tier)) &&
    !["retired", "delisted", "unavailable"].includes(card.status) &&
    !selected.some(
      (c) =>
        c.id !== replacing &&
        (c.id === card.id ||
          (!comp.rules.duplicates &&
            competitionPlayerId(c, comp) === competitionPlayerId(card, comp))),
    )
  );
}
/** Permanent rarity cards are edition-independent; free rounds retain old inventory. */
export function competitionPlayerId(
  card: FantasyCard,
  comp: FantasyCompetition,
) {
  return comp.rules.inventory_scope === "invited-nfl-test-v2"
    ? (card.canonical_player_id ?? card.player_id)
    : card.player_id;
}
export function competitionCardEligible(
  card: FantasyCard,
  comp: FantasyCompetition,
) {
  const rarity = comp.rules.inventory_scope === "invited-nfl-test-v2";
  return (
    (!card.inventory_scope || rarity) &&
    (rarity || card.season === comp.season) &&
    (!comp.eligible_player_ids ||
      comp.eligible_player_ids.includes(competitionPlayerId(card, comp)))
  );
}
export function nflCoverage(
  cards: FantasyCard[],
  comp: FantasyCompetition,
  owner: string,
) {
  const unique = new Map(
    cards
      .filter((c) => eligibleForPosition(c, c.position, comp, owner, []))
      .map((c) => [competitionPlayerId(c, comp), c]),
  );
  const counts = Object.fromEntries(
    ["QB", "RB", "WR", "TE"].map((p) => [
      p,
      [...unique.values()].filter((c) => c.position === p).length,
    ]),
  );
  const gaps = Object.entries({ QB: 1, RB: 2, WR: 2, TE: 1 })
    .filter(([p, n]) => counts[p] < n)
    .map(([p, n]) => `${p}: need ${n}, own ${counts[p]}`);
  if (counts.RB + counts.WR + counts.TE < 6)
    gaps.push(
      `RB/WR/TE for FLEX: need 6 combined, own ${counts.RB + counts.WR + counts.TE}`,
    );
  return { counts, gaps };
}
/** Allocate fixed slots first; FLEX receives the remaining eligible card once. */
export function fieldSlots(
  cards: FantasyCard[],
  formation: Record<string, number>,
) {
  const used = new Set<string>();
  return Object.entries(formation).flatMap(([position, count]) =>
    Array.from({ length: count }, () => {
      const card = cards.find(
        (c) =>
          !used.has(c.id) &&
          (c.position === position ||
            (position === "FLEX" && ["RB", "WR", "TE"].includes(c.position))),
      );
      if (card) used.add(card.id);
      return { position, card };
    }),
  );
}
export function playRounds(state: FantasyState, sport: string, now: number) {
  const rounds = state.competitions.filter(
    (c) => (c.sport ?? "football") === sport,
  );
  const current = rounds
    .filter((c) => Date.parse(c.locks_at) <= now)
    .sort((a, b) => Date.parse(b.locks_at) - Date.parse(a.locks_at))[0];
  const next = rounds
    .filter(
      (c) =>
        !c.scored_at &&
        Date.parse(c.locks_at) > now &&
        (!c.opens_at || Date.parse(c.opens_at) <= now),
    )
    .sort((a, b) => Date.parse(a.locks_at) - Date.parse(b.locks_at))[0];
  return { rounds, current, next };
}
export function countdown(until: string, now: number) {
  const seconds = Math.max(0, Math.floor((Date.parse(until) - now) / 1000));
  if (!Number.isFinite(seconds)) return "Time unavailable";
  if (!seconds) return "Deadline reached";
  const days = Math.floor(seconds / 86400),
    hours = Math.floor((seconds % 86400) / 3600),
    mins = Math.floor((seconds % 3600) / 60);
  return `${days ? `${days}d ` : ""}${hours}h ${mins}m ${seconds % 60}s`;
}
export const localTime = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

/** Rebuild only from immutable entry/score data, never from today's ownership selection. */
export function historicalCards(state: FantasyState, competitionId: string) {
  return (
    state.round_details?.find((r) => r.competition_id === competitionId)
      ?.cards ?? []
  );
}
export function footballBreakdown(
  stats: Record<string, number>,
  position: string,
  rules: Record<string, unknown>,
): { label: string; points: number }[] | null {
  const keys = [
    "minutes",
    "goals",
    "assists",
    "conceded",
    "saves",
    "yellow",
    "red",
    "own_goals",
  ];
  if (keys.some((k) => !Number.isFinite(stats[k]))) return null;
  const goal = rules.goal as Record<string, number>,
    clean = rules.clean_sheet as Record<string, number>;
  const scalar = [
    "appearance",
    "sixty_minutes",
    "assist",
    "save_group",
    "save_points",
    "yellow",
    "red",
    "own_goal",
    "conceded_group",
    "conceded_points",
  ];
  if (
    scalar.some((k) => !Number.isFinite(rules[k])) ||
    !Number.isFinite(goal?.[position]) ||
    !Number.isFinite(clean?.[position]) ||
    Number(rules.save_group) <= 0 ||
    Number(rules.conceded_group) <= 0
  )
    return null;
  if (stats.minutes === 0) return [{ label: "Did not play", points: 0 }];
  return [
    { label: "Appearance", points: Number(rules.appearance) },
    {
      label: "60+ minutes",
      points: stats.minutes >= 60 ? Number(rules.sixty_minutes) : 0,
    },
    { label: "Goals", points: stats.goals * goal[position] },
    { label: "Assists", points: stats.assists * Number(rules.assist) },
    {
      label: "Clean sheet",
      points: stats.minutes >= 60 && stats.conceded === 0 ? clean[position] : 0,
    },
    {
      label: "Saves",
      points:
        position === "GK"
          ? Math.floor(stats.saves / Number(rules.save_group)) *
            Number(rules.save_points)
          : 0,
    },
    {
      label: "Goals conceded",
      points: ["GK", "DEF"].includes(position)
        ? Math.floor(stats.conceded / Number(rules.conceded_group)) *
          Number(rules.conceded_points)
        : 0,
    },
    { label: "Yellow cards", points: stats.yellow * Number(rules.yellow) },
    { label: "Red cards", points: stats.red * Number(rules.red) },
    { label: "Own goals", points: stats.own_goals * Number(rules.own_goal) },
  ];
}
