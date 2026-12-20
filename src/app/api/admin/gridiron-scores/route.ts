import type { TransactionSql } from "postgres";
import {
  commercialToolOwner,
  commercialToolOrigin,
} from "@/server/commercial-tool-owner";
import { db, rateLimit } from "@/server/db";
import {
  gridironSeason,
  gridironWeek,
} from "@/core/gridiron-rounds";
import { readConfiguredRoundScores as readRoundScores } from "@/server/gridiron-live-source";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;
const reply = (value: unknown, status = 200) =>
  Response.json(value, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
async function handle(req: Request, start: boolean) {
  if (
    process.env.DOCKED_GRIDIRON_MANUAL_REFRESH !== "true"
  )
    return reply({ state: "disabled" }, 404);
  if (start && !commercialToolOrigin(req))
    return reply({ state: "denied" }, 403);
  const params = new URL(req.url).searchParams;
  const parsed = gridironWeek.nullable().safeParse(params.get("week"));
  if (
    !parsed.success ||
    [...params.keys()].some((k) => k !== "week") ||
    params.getAll("week").length > 1
  )
    return reply({ state: "invalid" }, 400);
  let who: Awaited<ReturnType<typeof commercialToolOwner>>;
  try {
    who = await commercialToolOwner();
  } catch {
    return reply({ state: "denied" }, 403);
  }
  if (
    who.aal !== "aal2" ||
    (req.headers.has("x-docked-owner") &&
      req.headers.get("x-docked-owner") !== who.user.id)
  )
    return reply({ state: "denied" }, 403);
  const asOwner = <T>(operation: (tx: TransactionSql) => Promise<T>) =>
    db().begin(async (tx) => {
      await tx`select set_config('request.jwt.claim.sub',${who.user.id},true),set_config('request.jwt.claims',${JSON.stringify({ sub: who.user.id, session_id: who.sessionId, aal: who.aal })},true)`;
      return operation(tx);
    });
  try {
    if (!(await rateLimit("gridiron-owner:" + who.user.id, 30, 60)))
      return reply({ state: "limited" }, 429);
    const [row] = await asOwner(
      (tx) =>
        tx`select private.owner_gridiron_refresh(${gridironSeason},${parsed.data}::int,${start ? "start" : "status"}) as job`,
    );
    const job = row.job;
    if (!start || job.state !== "started") return reply(job);
    try {
      const { receipt, points } = await readRoundScores(
        job.week,
        job.targets,
        job.previous ?? {},
      );
      const [done] = await asOwner(
        (tx) =>
          tx`select private.owner_gridiron_finish_cards(${job.run}::uuid,${tx.json(receipt)},${tx.json(points)}) result`,
      );
      return reply(done.result);
    } catch {
      await asOwner(
        (tx) =>
          tx`select private.owner_gridiron_finish(${job.run}::uuid,null,null)`,
      ).catch(() => {});
      return reply({ state: "failed", week: job.week }, 503);
    }
  } catch {
    return reply({ state: "unavailable" }, 503);
  }
}
export const GET = (request: Request) => handle(request, false);
export const POST = (request: Request) => handle(request, true);
