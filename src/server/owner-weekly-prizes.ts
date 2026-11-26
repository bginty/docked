import "server-only";
import {
  prizeEdit,
  prizeWeek,
  type WeeklyPrizePlan,
} from "@/core/weekly-prize-plans";
import { db, rateLimit } from "./db";
import { requireRole } from "./auth";

export async function ownerWeeklyPrize(
  slot: unknown,
  change?: unknown,
): Promise<WeeklyPrizePlan> {
  const who = await requireRole(["owner"]);
  if (process.env.DOCKED_BETA_STAGING === "true" || who.aal !== "aal2")
    throw Error("Owner MFA required");
  const { sport, mode, week } = prizeWeek.parse(slot);
  const edit = change === undefined ? null : prizeEdit.parse(change);
  if (!(await rateLimit("weekly-prize:" + who.user.id, 30, 60)))
    throw Error("Please wait before retrying");
  return db().begin(async (tx) => {
    await tx`select set_config('request.jwt.claim.sub',${who.user.id},true),set_config('request.jwt.claims',${JSON.stringify({ sub: who.user.id, session_id: who.sessionId, aal: who.aal })},true)`;
    const [row] =
      await tx`select private.owner_weekly_prize_plan(${sport},${mode},${week}::date,${edit?.revision ?? null}::int,${edit?.description ?? null}) plan`;
    return row.plan as WeeklyPrizePlan;
  });
}
