import { z } from "zod";
import { hasCoreCompetition } from "./competition-display";
import { publicSports } from "./public-customer";

export const prizeWeek = z.object({
  sport: z.enum(publicSports),
  mode: z.enum(["SALARY_CAP", "OPEN", "CORE_ONLY"]),
  week: z.iso
    .date()
    .refine(
      (value) => new Date(value + "T00:00:00Z").getUTCDay() === 1,
      "Choose a Monday",
    ),
}).refine(p => p.mode !== "CORE_ONLY" || hasCoreCompetition(p.sport), "The Core competition is unavailable for this sport");
export type PrizeWeek = z.infer<typeof prizeWeek>;
export type WeeklyPrizePlan = { revision: number; description: string };
export const prizeEdit = z.object({
  revision: z.number().int().min(0).max(2147483646),
  description: z.string().trim().min(1).max(240),
});

export function sydneyWeekStart(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Sydney",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value);
  const date = new Date(Date.UTC(part("year"), part("month") - 1, part("day")));
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}
