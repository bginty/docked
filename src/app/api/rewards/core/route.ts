import { z } from "zod";
import { sameOrigin } from "@/server/auth";
import {
  claimRollingCore,
  rollingCoreStatus,
} from "@/server/rolling-core-claim";
import { boundedCommunityBody } from "@/core/community-social";
import {
  memberCommercial,
  CommercialRateLimit,
} from "@/server/member-commercial";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
const respond = (body: unknown, status = 200) =>
  Response.json(body, { status, headers });
const disabled = () => process.env.DOCKED_ROLLING_CORE_PACKS !== "true";
const claim = z
  .object({
    expectedMember: z.string().uuid(),
    sport: z.enum(["nfl", "afl", "nrl"]),
    previous: z.string().uuid().nullable(),
  })
  .strict();

function failure(error: unknown) {
  if (
    error instanceof Error &&
    [
      "Commercial approvals required",
      "Permanent issuance disabled",
      "Card issuance is paused",
      "Daily packs are paused",
    ].includes(error.message)
  )
    return respond(
      {
        code: "ISSUANCE_PAUSED",
        error: "Daily pack claims are temporarily paused.",
      },
      503,
    );
  if (error instanceof CommercialRateLimit)
    return respond({ error: "Try again shortly." }, 429);
  if (
    error instanceof Error &&
    ["Daily claim changed", "Daily pack not due"].includes(error.message)
  )
    return respond(
      { error: "Your daily claim changed. Refresh to see your pack." },
      409,
    );
  return respond(
    { error: "Daily pack unavailable. Refresh to check your claim." },
    403,
  );
}
export async function GET() {
  if (disabled()) return respond({ enabled: false });
  try {
    const member = await memberCommercial();
    const result = await member.rewardSession(rollingCoreStatus);
    return respond(result);
  } catch (error) {
    return failure(error);
  }
}
export async function POST(req: Request) {
  if (disabled() || !sameOrigin(req))
    return respond({ error: "Claim unavailable." }, 403);
  try {
    const body = claim.parse(
      JSON.parse(
        new TextDecoder().decode(await boundedCommunityBody(req, 1024)),
      ),
    );
    const member = await memberCommercial("mutation");
    if (member.member !== body.expectedMember)
      return respond({ error: "Account changed. Refresh to continue." }, 409);
    const result = await member.rewardSession((tx, id) =>
      claimRollingCore(tx, id, body.sport, body.previous),
    );
    return respond(result);
  } catch (error) {
    return failure(error);
  }
}
