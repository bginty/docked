import { createHash, timingSafeEqual } from "node:crypto";
import { friendPacksOpen } from "@/server/public-referral-status";
import { commercialRuntime } from "@/server/commercial-runtime";
import { currentConsentVersions } from "@/core/auth-readiness";
import { referralProgramEnabled } from "@/core/referral-rewards";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  if (!secret || secret.length < 32 || req.headers.has("origin") || req.headers.has("x-forwarded-authorization") || !timingSafeEqual(digest(req.headers.get("authorization") ?? ""), digest("Bearer " + secret)))
    return new Response(null, { status: 401 });
  if (!referralProgramEnabled()) return new Response(null, { status: 204 });
  const { ledger } = await commercialRuntime();
  const keys = await ledger.sql<{spin: string}[]>`select spin from commercial_billing.round_one_pending()`;
  const versions = currentConsentVersions();
  let delivered = 0, blocked = 0;
  const deadline = Date.now() + 40000;
  for (const { spin } of keys) {
    if (Date.now() >= deadline) break;
    try {
      if (await ledger.deliverRoundOneReferral(spin, versions)) delivered++;
    } catch {
      // Keep the earned ticket pending. One unavailable sport or held member
      // must never roll back a different winner's sealed pack.
      blocked++;
      await ledger.sql`select commercial_billing.defer_round_one_award(${spin}::uuid)`;
    }
  }
  if (await friendPacksOpen()) {
    const pairs = await ledger.sql<{id: string}[]>`select id from commercial_billing.friend_pack_pending()`;
    for (const { id } of pairs) {
      if (Date.now() >= deadline) break;
      try {
        delivered += Number(await ledger.deliverFriendPair(id, versions));
      } catch {
        blocked++;
        await ledger.sql`select commercial_billing.defer_friend_pack(${id}::uuid)`;
      }
    }
  }
  if (blocked) console.error("referral_award_delivery_requires_attention", { blocked });
  return Response.json({ delivered, blocked }, { status: blocked ? 503 : 200, headers: { "Cache-Control": "no-store" } });
}
