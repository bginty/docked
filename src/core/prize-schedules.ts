import { creditName } from "../brand/customer-brand";
import { sportDisplayName, sportDisplayText } from "./customer-sports";
import { z } from "zod";
import { paidPackOffers } from "./paid-pack-catalogue";
export const prizeItem = z
  .object({
    from: z.number().int().min(1).max(100000),
    to: z.number().int().min(1).max(100000),
    description: z.string().trim().min(1).max(240),
    type: z.enum(["credits", "card", "pack", "other"]),
    amount: z.number().int().positive().max(1e9),
    productVersion: z.string().min(1).max(160).optional(),
  })
  .strict();
export const prizeItems = z
  .array(prizeItem)
  .min(1)
  .max(100)
  .superRefine((items, ctx) => {
    for (const [index, item] of items.entries()) {
      if (
        item.to < item.from ||
        items
          .slice(0, index)
          .some(
            (other) =>
              item.from <= other.to &&
              other.from <= item.to &&
              !(
                item.from === other.from &&
                item.to === other.to &&
                item.type !== other.type
              ),
          )
      )
        ctx.addIssue({
          code: "custom",
          message: "Finishing ranges must not overlap",
        });
    }
  });
export const prizeCommand = z
  .object({
    action: z.literal("prizes"),
    competition: z.string().uuid(),
    scope: z.enum(["weekly", "season"]),
    items: prizeItems,
    publish: z.boolean(),
    revision: z.number().int().nonnegative(),
    reason: z.string().trim().min(1).max(500),
  })
  .strict();
export type PrizeItem = z.infer<typeof prizeItem>;
export function australianPrizePack(version?: string) {
  const match = /^(standard|premium)-(1|3|9)-(afl|nrl)-real-roster-beta-v1$/.exec(version ?? "");
  return match ? { premium: match[1] === "premium", count: Number(match[2]), sport: match[3] } : null;
}
export function prizeRewardLabel(item: PrizeItem) {
  if (item.type === "credits")
    return `${item.amount.toLocaleString("en-AU")} ${creditName}`;
  const sportProduct = item.type === "pack" && australianPrizePack(item.productVersion);
  if (sportProduct)
    return `${item.amount} × ${sportProduct.premium ? "Premium" : "Standard"} ${sportProduct.count} Pack ${sportDisplayName(sportProduct.sport)}`;
  const product =
    item.type === "pack" &&
    paidPackOffers.find((p) => p.id === item.productVersion);
  return product ? `${item.amount} × ${product.name} American Football` : sportDisplayText(item.description);
}
export function finishingPosition(position: number) {
  const ending = position % 100;
  return `${position}${ending >= 11 && ending <= 13 ? "th" : (({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[position % 10] ?? "th")}`;
}
export type PrizeSchedule = {
  id: string;
  sport: string;
  mode: string;
  season: string;
  scope: "weekly" | "season";
  week: number;
  items: PrizeItem[];
};
export type PrizeCompetition = {
  salaryLabel?: string;
  id: string;
  name: string;
  sport: string;
  mode: string;
  season: string;
  week: number;
};
export type PrizeAdminView = {
  templates?: {
    version: string;
    sport: string;
    mode: string;
    active: boolean;
    tiePolicy: string | null;
    items: PrizeItem[];
  }[];
  rewardAudit?: {
    recipient: string;
    competition: string;
    round: string;
    sport: string;
    place: number;
    schedule: string;
    reward: PrizeItem;
    reference: string;
    status: string;
    at: number;
  }[];
  schedules: (Omit<PrizeSchedule, "items"> & {
    competition_id: string;
    draft: PrizeItem[];
    published: PrizeItem[] | null;
    revision: number;
  })[];
  competitions: PrizeCompetition[];
  names: { user: string; name: string }[];
  audit: {
    actor: string;
    action: string;
    subject: string;
    created_at: string;
    details: Record<string, unknown>;
  }[];
};
export function prizeSelection(
  competitions: PrizeCompetition[],
  query: Record<string, string | undefined>,
  sport: string,
) {
  const requested = competitions.find(
    (c) => c.id === query.competition && c.sport === sport,
  );
  const mode =
    query.mode === "OPEN" || query.mode === "SALARY_CAP" || (query.mode === "CORE_ONLY" && competitions.some(c => c.sport === sport && c.mode === "CORE_ONLY"))
      ? query.mode
      : (requested?.mode ?? "SALARY_CAP");
  const options = competitions.filter(
    (c) => c.sport === sport && c.mode === mode,
  );
  const seasons = [...new Set(options.map((c) => c.season))].sort().reverse();
  const season = seasons.includes(query.season ?? "")
    ? query.season!
    : (requested?.season ?? seasons[0] ?? "");
  const weeks = options
    .filter((c) => c.season === season)
    .sort((a, b) => b.week - a.week || a.id.localeCompare(b.id));
  const round =
    weeks.find((c) => c.id === query.competition) ??
    weeks.find((c) => c.week === Number(query.week)) ??
    weeks[0];
  const period = query.period === "season" ? "season" : "weekly";
  return { mode, season, seasons, weeks, round, period };
}
export function competitionHref(
  path: string,
  query: Record<string, string | undefined>,
) {
  const params = new URLSearchParams();
  for (const key of [
    "sport",
    "competition",
    "mode",
    "period",
    "season",
    "week",
    "series",
  ])
    if (query[key]) params.set(key, query[key]!);
  return `${path}?${params}`;
}
