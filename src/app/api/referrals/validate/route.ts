import { sameOrigin } from "@/server/auth";
import { db, rateLimit } from "@/server/db";
import {
  friendCodePattern,
  referralProgramEnabled,
} from "@/core/referral-rewards";
import { boundedCommunityBody } from "@/core/community-social";
import { hash } from "@/core/canonical-hash";
import { australianRegion } from "@/core/australian-region";
export async function POST(req: Request) {
  const reply = (valid: boolean, status = 200) =>
    Response.json(
      { valid },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  if (!sameOrigin(req) || !referralProgramEnabled()) return reply(false, 403);
  const body = await boundedCommunityBody(req, 400)
    .then((b) => JSON.parse(new TextDecoder().decode(b)))
    .catch(() => null);
  if (
    typeof body?.code !== "string" ||
    body.code.length > 64 ||
    !friendCodePattern.test(body.code)
  )
    return reply(false);
  const ip =
    req.headers.get("x-vercel-forwarded-for") ??
    req.headers.get("x-forwarded-for") ??
    "unknown";
  if (!(await rateLimit("friend-validate:" + hash(ip), 25, 60)))
    return reply(false, 429);
  // Before a state is chosen, check the sponsor against a participating region.
  const region = body.region
    ? typeof body.region === "string" && australianRegion(body.region)
    : "NSW";
  if (!region) return reply(false);
  const [row] =
    await db()`select private.friend_code_available(${body.code.toUpperCase()},${region}) valid`;
  return reply(row.valid === true);
}
