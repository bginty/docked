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

const requestClaim = z.union([
  claim,
  claim
    .omit({ previous: true })
    .extend({ kind: z.literal("starter") })
    .strict(),
]);

function failure(error: unknown, starter = false) {
  if (error instanceof CommercialRateLimit)
    return respond({ error: "Try again shortly." }, 429);
  if (starter)
    return respond(
      { error: "Starter packs unavailable. Check My Packs or try again." },
      409,
    );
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
export async function GET(req: Request) {
  if (disabled()) return respond({ enabled: false });
  const sport = new URL(req.url).searchParams.get("sport");
  if (sport !== null && !claim.shape.sport.safeParse(sport).success)
    return respond({ error: "Unknown sport." }, 400);
  try {
    const member = await memberCommercial();
    const result = await member.rewardSession((tx, id) =>
      rollingCoreStatus(tx, id, sport ?? undefined),
    );
    return respond(result);
  } catch (error) {
    return failure(error);
  }
}
export async function POST(req: Request) {
  if (disabled() || !sameOrigin(req))
    return respond({ error: "Claim unavailable." }, 403);
  let starter = false;
  try {
    const body = requestClaim.parse(
      JSON.parse(
        new TextDecoder().decode(await boundedCommunityBody(req, 1024)),
      ),
    );
    const sport = new URL(req.url).searchParams.get("sport");
    if (sport !== null && sport !== body.sport)
      return respond({ error: "Sport changed. Refresh to continue." }, 409);
    starter = "kind" in body;
    const member = await memberCommercial("mutation");
    if (member.member !== body.expectedMember)
      return respond({ error: "Account changed. Refresh to continue." }, 409);
    if ("kind" in body) {
      const result = await member.rewardSession(async (tx, id) => {
        const [receipt] =
          await tx`select commercial_billing.claim_core_starter(${id}::uuid,'all') scope`;
        // The shop sport is only the destination when viewing the bundle.
        const allSports = receipt.scope === "all";
        return { member: id, sport: allSports ? body.sport : receipt.scope, allSports };
      });
      return respond(result);
    }
    const result = await member.rewardSession((tx, id) =>
      claimRollingCore(tx, id, body.sport, body.previous, sport !== null),
    );
    return respond(result);
  } catch (error) {
    return failure(error, starter);
  }
}
