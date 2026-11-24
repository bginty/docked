import { hash } from "@/core/canonical-hash";
import { rateLimit } from "@/server/db";
import {
  appleInstallEnvironmentRequest,
  readAppleInstallReceipt,
} from "@/server/apple-install-environment";

export const runtime = "nodejs";
export const maxDuration = 20;
export async function POST(req: Request) {
  if (
    process.env.VERCEL_ENV !== "production" ||
    process.env.DOCKED_APPLE_APP_RECEIPT_ROUTING !== "true"
  )
    return new Response(null, {
      status: 503,
      headers: { "Cache-Control": "private, no-store" },
    });
  return appleInstallEnvironmentRequest(req, {
    appId: Number(process.env.DOCKED_APPLE_APP_ID),
    admit: async (source) =>
      (await rateLimit("apple-install-source:" + hash(source), 20, 60)) &&
      (await rateLimit("apple-install-global", 240, 60)),
    read: readAppleInstallReceipt,
  });
}
