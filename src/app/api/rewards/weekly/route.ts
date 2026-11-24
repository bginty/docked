import { z } from "zod";
import { sameOrigin } from "@/server/auth";
import { boundedCommunityBody } from "@/core/community-social";
import {
  memberCommercial,
  CommercialRateLimit,
} from "@/server/member-commercial";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
const respond = (body: unknown, status = 200) =>
  Response.json(body, { status, headers });
const disabled = () => process.env.DOCKED_WEEKLY_CORE_PACKS !== "true";
const claim = z
  .object({
    expectedMember: z.string().uuid(),
    sport: z.enum(["nfl", "afl", "nrl"]),
    previous: z.string().uuid().nullable(),
  })
  .strict();

function failure(error: unknown) {
  if (error instanceof CommercialRateLimit)
    return respond({ error: "Try again shortly." }, 429);
  if (
    error instanceof Error &&
    ["Weekly claim changed", "Weekly pack not due"].includes(error.message)
  )
    return respond(
      { error: "Your weekly claim changed. Refresh to see your pack." },
      409,
    );
  return respond(
    { error: "Weekly pack unavailable. Refresh to check your claim." },
    403,
  );
}
export async function GET() {
  if (disabled()) return respond({ enabled: false });
  try {
    const member = await memberCommercial();
    const result = await member.rewardSession(async (tx, id) => {
      const [row] =
        await tx`select commercial_billing.weekly_core_status(${id}::uuid) status`;
      return row.status;
    });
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
    const result = await member.rewardSession(async (tx, id) => {
      await tx`select commercial_billing.claim_weekly_core(${id}::uuid,${body.sport},${body.previous}::uuid)`;
      const [row] =
        await tx`select commercial_billing.weekly_core_status(${id}::uuid) status`;
      return row.status;
    });
    return respond(result);
  } catch (error) {
    return failure(error);
  }
}
