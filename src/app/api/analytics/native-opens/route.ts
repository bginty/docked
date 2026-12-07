import { z } from "zod";
import { boundedCommunityBody } from "@/core/community-social";
import { requireIdentity, sameOrigin } from "@/server/auth";
import { rateLimit } from "@/server/db";
import {
  appOpenTrackingStart,
  countsOpensFor,
  recordNativeOpen,
} from "@/server/native-app-opens";

const headers = { "Cache-Control": "private, no-store" };
const empty = (status: number) => new Response(null, { status, headers });
const open = z.object({ openId: z.uuidv4() }).strict();
function eligibleClient(request: Request) {
  const agent = request.headers.get("user-agent") ?? "";
  return (
    appOpenTrackingStart() &&
    request.headers.get("dnt") !== "1" &&
    request.headers.get("sec-gpc") !== "1" &&
    (/\bDockedIOS\b/.test(agent) ||
      (/Android/i.test(agent) && /; wv\)/i.test(agent)))
  );
}
export async function GET(request: Request) {
  let enabled = false;
  if (eligibleClient(request)) {
    try {
      enabled = await countsOpensFor((await requireIdentity()).user.id);
    } catch {
      /* No measurement when sign-in or consent is unavailable. */
    }
  }
  return Response.json({ enabled }, { headers });
}
export async function POST(request: Request) {
  if (!eligibleClient(request) || !sameOrigin(request)) return empty(403);
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return empty(415);
  let openId: string;
  try {
    const bytes = await boundedCommunityBody(request, 128);
    openId = open.parse(JSON.parse(new TextDecoder().decode(bytes))).openId;
  } catch {
    return empty(400);
  }
  const who = await requireIdentity().catch(() => null);
  if (!who) return empty(401);
  try {
    if (!(await rateLimit(`native-open:${who.user.id}`, 8))) return empty(429);
    await recordNativeOpen(who.user.id, openId);
    return empty(204);
  } catch {
    return empty(503);
  }
}
