import { z } from "zod";
import { publicSports } from "./public-customer";

export const prizeWeek = z.object({
  sport: z.enum(publicSports),
  mode: z.enum(["SALARY_CAP", "OPEN"]),
  week: z.iso
    .date()
    .refine(
      (value) => new Date(value + "T00:00:00Z").getUTCDay() === 1,
      "Choose a Monday",
    ),
});
export type PrizeWeek = z.infer<typeof prizeWeek>;
export type WeeklyPrizePlan = { revision: number; description: string };
export const prizeEdit = z.object({
  revision: z.number().int().min(0).max(2147483646),
  description: z.string().trim().min(1).max(240),
});

export function plannedWeeklyPrizePacks(sport: PrizeWeek["sport"]) {
  const name = sport.toUpperCase();
  return [
    { place: "1st place", pack: `one ${name} Premium 9-card pack` },
    { place: "2nd place", pack: `one ${name} Premium 3-card pack` },
    { place: "3rd place", pack: `one ${name} Premium 1-card pack` },
  ];
}

export function weeklyPrizeDraft(sport: PrizeWeek["sport"], plan: WeeklyPrizePlan) {
  if (plan.revision > 0) return plan.description;
  return plannedWeeklyPrizePacks(sport)
    .map(({ place, pack }) => `${place}: ${pack}`)
    .join("\n");
}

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
