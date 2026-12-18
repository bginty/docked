import "server-only";
import { z } from "zod";
import { db } from "./db";
import { requireRole } from "./auth";
import { founderReport, type Facts } from "@/core/founder-report";
import {
  categories,
  channels,
  financialFields,
  goals,
  periods,
  type Change,
  type Filter,
} from "@/core/founder-definitions";

type Owner = Awaited<ReturnType<typeof requireRole>>;
const month = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/);
const money = z.number().min(0).max(100000000).multipleOf(0.01);
const day = z.iso
  .date()
  .min(10)
  .refine((d) => d >= "2020-01-01" && d < "2100-01-01");
const entry = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("expense"),
    data: z
      .strictObject({
        category: z.enum(categories),
        channel: z.enum(channels),
        cost: money,
        frequency: z.enum(["once", "monthly", "quarterly", "annual"]),
        start: day,
        end: day.optional(),
        replaces: z.number().int().positive().optional(),
      })
      .refine(
        (x) => (!x.end || x.end >= x.start) && (x.cost > 0 || !!x.replaces),
      ),
  }),
  z.object({
    kind: z.literal("delivery"),
    data: z.strictObject({
      daily: z.boolean(),
      weekly: z.boolean(),
      monthly: z.boolean(),
      threshold: z.number().min(1).max(100),
    }),
  }),
  z.object({
    kind: z.literal("target"),
    data: z.strictObject({
      month,
      metric: z.enum(Object.keys(goals)),
      value: money.positive(),
    }),
  }),
  z.object({
    kind: z.literal("close"),
    data: z
      .strictObject({
        month,
        ...Object.fromEntries(
          Object.keys(financialFields).map((key) => [key, money]),
        ),
      })
      .refine(
        (x) =>
          x.month <
          new Intl.DateTimeFormat("sv-SE", {
            timeZone: "Australia/Sydney",
            year: "numeric",
            month: "2-digit",
          }).format(new Date()),
      ),
  }),
]);
const filter = z.object({
  period: z.enum(Object.keys(periods)).optional(),
  month: month.optional(),
  start: day.optional(),
  end: day.optional(),
  sport: z.enum(["nfl", "afl", "nrl"]).optional(),
  mode: z.enum(["OPEN", "SALARY_CAP", "CORE_ONLY"]).optional(),
  platform: z.enum(["iOS", "Android", "Web", "Unknown"]).optional(),
  source: z.enum(channels).optional(),
  season: z
    .string()
    .regex(/^20\d\d$/)
    .optional(),
  week: z
    .string()
    .regex(/^\d{1,2}$/)
    .optional(),
});
async function withOwner(
  who: Owner,
  write?: { id: string; kind: string; data: object },
) {
  return db().begin(async (tx) => {
    await tx`select set_config('request.jwt.claim.sub',${who.user.id},true),set_config('request.jwt.claims',${JSON.stringify({ sub: who.user.id, session_id: who.sessionId, aal: who.aal })},true),set_config('statement_timeout','4500',true)`;
    if (write)
      await tx`select private.founder_write(${write.id}::uuid,${write.kind},${JSON.stringify(write.data)}::jsonb)`;
    const [r] = await tx`select private.founder_read() as facts`;
    return r.facts as Facts;
  });
}
export async function loadFounder(who: Owner, q: Filter) {
  const data = await withOwner(who);
  return founderReport(data, filter.parse(q));
}
export async function updateFounder(
  input: Filter,
  change?: Change,
  id?: string,
) {
  "use server";
  try {
    const owner = await requireRole(["owner"]);
    const q = filter.parse(input);
    const write = change
      ? { id: z.uuid().parse(id), ...entry.parse(change) }
      : undefined;
    const data = await withOwner(owner, write);
    return founderReport(data, q);
  } catch {
    return null;
  }
}
