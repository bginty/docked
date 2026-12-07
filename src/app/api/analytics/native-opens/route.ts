import { z } from "zod";
import { boundedCommunityBody } from "@/core/community-social";
import { requireIdentity, sameOrigin } from "@/server/auth";
import { rateLimit } from "@/server/db";
import {
  appOpenTrackingStart,
  openPreference,
  setOpenPreference,
  recordNativeOpen,
} from "@/server/native-app-opens";

const headers = { "Cache-Control": "private, no-store" };
const empty = (status: number) => new Response(null, { status, headers });
const open = z.object({ openId: z.uuidv4() }).strict();
const choice = z.discriminatedUnion("enabled", [
  z.object({ member: z.uuid(), enabled: z.literal(false) }).strict(),
  z
    .object({ member: z.uuid(), enabled: z.literal(true), openId: z.uuidv4() })
    .strict(),
]);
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
  if (eligibleClient(request)) {
    try {
      const member = (await requireIdentity()).user.id;
      const enabled = await openPreference(member);
      return Response.json(
        enabled === null ? { enabled: false, promptFor: member } : { enabled },
        { headers },
      );
    } catch {
      /* No measurement when sign-in or consent is unavailable. */
    }
  }
  return Response.json({ enabled: false }, { headers });
}

export async function PUT(request: Request) {
  if (!eligibleClient(request) || !sameOrigin(request)) return empty(403);
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return empty(415);
  let answer: z.infer<typeof choice>;
  try {
    answer = choice.parse(
      JSON.parse(
        new TextDecoder().decode(await boundedCommunityBody(request, 256)),
      ),
    );
  } catch {
    return empty(400);
  }
  const who = await requireIdentity().catch(() => null);
  if (!who) return empty(401);
  if (who.user.id !== answer.member) return empty(409);
  try {
    if (!(await rateLimit(`native-open-preference:${who.user.id}`, 10)))
      return empty(429);
    await setOpenPreference(
      who.user.id,
      answer.enabled,
      answer.enabled ? { openId: answer.openId } : {},
    );
    return empty(204);
  } catch {
    return empty(503);
  }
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
