import postgres from "postgres";
import { databaseConnectionOptions } from "@/server/database-tls";
import {
  runScheduledScores,
  validScoreCron,
} from "@/server/gridiron-scheduled";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;
const empty = (status: number) =>
  new Response(null, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

export async function GET(req: Request) {
  if (!validScoreCron(req, process.env.CRON_SECRET)) return empty(401);
  if (
    process.env.DOCKED_GRIDIRON_AUTO_REFRESH !== "true" ||
    process.env.DOCKED_HOSTED_PRODUCTION !== "true" ||
    process.env.VERCEL_ENV !== "production"
  )
    return empty(204);

  // Never fall back to customer credentials or a service-role connection.
  const url = process.env.GRIDIRON_SCHEDULER_DATABASE_URL;
  if (!url) return empty(503);
  try {
    if (new URL(url).username.split(".")[0] !== "docked_gridiron_scheduler")
      return empty(503);
    const sql = postgres(url, {
      ...databaseConnectionOptions(url),
      prepare: false,
      max: 1,
      connect_timeout: 8,
      idle_timeout: 5,
    });
    try {
      const result = await runScheduledScores({
        async claim() {
          const [row] = await sql`select gridiron_jobs.claim() as job`;
          return row.job;
        },
        async finish(run, data) {
          const [row] = await sql`select gridiron_jobs.finish(
            ${run}::uuid, ${data ? sql.json(data.receipt) : null}::jsonb,
            ${data ? sql.json(data.points) : null}::jsonb
          ) as result`;
          return row.result;
        },
      });
      return result.state === "saved"
        ? Response.json(result, {
            headers: { "Cache-Control": "private, no-store" },
          })
        : empty(204);
    } finally {
      await sql.end({ timeout: 3 });
    }
  } catch {
    console.error("gridiron_postgame_check_failed");
    return empty(503);
  }
}
