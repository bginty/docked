import type { Sql } from "postgres";
import webpush from "web-push";
import { readNativeEndpoint } from "@/core/lounge-native-push";
import { safePushEndpoint } from "@/core/web-push";
import { sendNativeLoungeAlert } from "./lounge-native-push";

export async function dispatchMarketOffers(sql: Sql) {
  const jobs = await sql`select * from private.claim_market_alerts(true)`;
  await Promise.all(jobs.map(async (job) => {
    const kind = job.chat ? "market-chat" : "market-offer";
    let outcome: "retry" | "sent" | "expired" = "retry";
    try {
      const device = readNativeEndpoint(job.endpoint);
      if (device) {
        outcome = await sendNativeLoungeAlert(device, {
          channel: "main", message: job.message, room: job.room,
        }, kind);
      } else if (!safePushEndpoint(job.endpoint)) {
        outcome = "expired";
      } else {
        const { WEB_PUSH_VAPID_SUBJECT: subject, WEB_PUSH_VAPID_PUBLIC_KEY: publicKey,
          WEB_PUSH_VAPID_PRIVATE_KEY: privateKey } = process.env;
        if (subject && publicKey && privateKey) {
          await webpush.sendNotification({ endpoint: job.endpoint, keys: job.keys },
            JSON.stringify({ kind, id: job.message, room: job.room }),
            { vapidDetails: { subject, publicKey, privateKey }, TTL: 300, timeout: 8000 });
          outcome = "sent";
        }
      }
    } catch (error) {
      if ([404, 410].includes((error as { statusCode?: number }).statusCode ?? 0)) outcome = "expired";
    }
    await sql`select private.finish_market_offer_push(${job.id},${job.lease},${outcome})`;
  }));
  return jobs.length;
}
