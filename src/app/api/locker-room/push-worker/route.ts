import { timingSafeEqual, createHash } from "node:crypto";
import postgres from "postgres";
import webpush from "web-push";
import { safePushEndpoint } from "@/core/web-push";
import { databaseConnectionOptions } from "@/server/database-tls";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET,
    url = process.env.LOUNGE_PUSH_DATABASE_URL;
  const hash = (v: string) => createHash("sha256").update(v).digest();
  if (
    !secret ||
    !timingSafeEqual(
      hash(req.headers.get("authorization") ?? ""),
      hash("Bearer " + secret),
    )
  )
    return new Response(null, { status: 401 });
  if (
    process.env.DOCKED_LOCKER_ROOM !== "true" ||
    process.env.DOCKED_LOUNGE_PUSH !== "true"
  )
    return new Response(null, { status: 204 });
  const publicKey = process.env.WEB_PUSH_VAPID_PUBLIC_KEY,
    privateKey = process.env.WEB_PUSH_VAPID_PRIVATE_KEY,
    subject = process.env.WEB_PUSH_VAPID_SUBJECT;
  if (!url || !publicKey || !privateKey || !subject)
    return new Response(null, { status: 503 });
  const sql = postgres(url, {
    ...databaseConnectionOptions(url),
    prepare: false,
    max: 1,
    connect_timeout: 5,
  });
  try {
    const jobs = await sql`select * from private.claim_lounge_push()`;
    await Promise.all(
      jobs.map(async (j) => {
        let outcome = "retry";
        try {
          if (!safePushEndpoint(j.endpoint)) outcome = "expired";
          else {
            await webpush.sendNotification(
              { endpoint: j.endpoint, keys: j.keys },
              JSON.stringify({
                kind: "lounge",
                id: j.id,
                channel: j.channel,
                message: j.message,
              }),
              {
                vapidDetails: { subject, publicKey, privateKey },
                TTL: 300,
                timeout: 8000,
              },
            );
            outcome = "sent";
          }
        } catch (e) {
          if (
            [404, 410].includes((e as { statusCode?: number }).statusCode ?? 0)
          )
            outcome = "expired";
        }
        await sql`select private.finish_lounge_push(${j.id},${j.lease},${outcome})`;
      }),
    );
    return Response.json(
      { processed: jobs.length },
      { headers: { "Cache-Control": "no-store" } },
    );
  } finally {
    await sql.end({ timeout: 3 });
  }
}
