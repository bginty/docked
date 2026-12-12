import { z } from "zod";
import { sameOrigin, identity } from "@/server/auth";
import { boundedCommunityBody } from "@/core/community-social";
import { friendReceipt } from "@/server/friend-dashboard";
import { memberCommercial } from "@/server/member-commercial";
import { referralProgramEnabled } from "@/core/referral-rewards";
const respond = (body: object, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const invitation = z
  .object({
    email: z.email().max(254),
    sport: z.enum(["afl", "nfl", "nrl"]),
    consent: z.literal(true),
  })
  .strict();
export async function POST(req: Request) {
  if (!sameOrigin(req) || !referralProgramEnabled())
    return respond({ error: "Invitations are unavailable." }, 403);
  const data = invitation.safeParse(
    await boundedCommunityBody(req, 1500)
      .then((b) => JSON.parse(new TextDecoder().decode(b)))
      .catch(() => null),
  );
  if (!data.success)
    return respond(
      { error: "Enter an email address and confirm permission." },
      400,
    );
  try {
    // Invitation limits live in the referral transaction, independently of the purchase quota.
    const member = await memberCommercial();
    const { email, sport } = data.data;
    const ticket = await member.rewardSession(
      async (tx) =>
        (
          await tx`select commercial_billing.request_friend_mail(${email},${sport},true) ticket`
        )[0].ticket,
    );
    return respond({ ticket }, 202);
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes("Daily invitation limit")
    )
      return respond(
        {
          error:
            "You can request five invitations in 24 hours. Try again tomorrow.",
        },
        429,
      );
    return respond(
      {
        error:
          "We couldn’t request an invitation. Check your referral eligibility and try again.",
      },
      403,
    );
  }
}
export async function GET(req: Request) {
  const ticket = z
    .uuid()
    .safeParse(new URL(req.url).searchParams.get("ticket"));
  const who = await identity();
  if (!ticket.success || !who || (who.mfaRequired && who.aal !== "aal2"))
    return respond({}, 403);
  const status = await friendReceipt(who, ticket.data);
  return status ? respond(status) : respond({}, 404);
}
