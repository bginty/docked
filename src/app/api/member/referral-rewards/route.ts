import { NextResponse } from "next/server";
import { sameOrigin } from "@/server/auth";
import { boundedCommunityBody } from "@/core/community-social";
import { referralProgramEnabled } from "@/core/referral-rewards";
import { memberReferral, referralCommand } from "@/server/referral-rewards";
import { CommercialRateLimit } from "@/server/member-commercial";

export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  if (!sameOrigin(request) || !referralProgramEnabled())
    return NextResponse.json(
      { error: "Referrals are unavailable." },
      { status: 403, headers },
    );
  const input = await boundedCommunityBody(request, 1024)
    .then((bytes) => JSON.parse(new TextDecoder().decode(bytes)))
    .catch(() => null);
  const command = referralCommand.safeParse(input);
  if (!command.success)
    return NextResponse.json(
      { error: "Invalid referral request." },
      { status: 400, headers },
    );
  try {
    return NextResponse.json(await memberReferral(command.data), { headers });
  } catch (e) {
    return NextResponse.json(
      { error: "Unable to load your referral reward. Please try again." },
      { status: e instanceof CommercialRateLimit ? 429 : 409, headers },
    );
  }
}
