import { NextResponse } from "next/server";
import { sameOrigin } from "@/server/auth";
import { publicPhoneCommand } from "@/server/public-phone";
import { scheduleCoreStarter } from "@/server/core-starter";
import { referralProgramEnabled } from "@/core/referral-rewards";
import { boundedCommunityBody } from "@/core/community-social";
import {
  publicPhoneErrorMessage,
  PhoneThrottleError,
} from "@/core/phone-challenge";
export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  if (!sameOrigin(request))
    return NextResponse.json(
      { error: "Origin denied" },
      { status: 403, headers },
    );
  try {
    const text = new TextDecoder().decode(
      await boundedCommunityBody(request, 1024),
    );
    const result = await publicPhoneCommand(JSON.parse(text));
    if (result.verified) scheduleCoreStarter();
    if (result.verified && referralProgramEnabled()) {
      // A later panel read retries from authoritative verification records.
      // A reward service failure must never invalidate a completed Auth challenge.
      try {
        const { confirmSignupReferral } =
          await import("@/server/referral-rewards");
        await confirmSignupReferral();
      } catch {
        console.warn("referral_qualification_deferred");
      }
    }
    return NextResponse.json(result, {
      headers,
    });
  } catch (error) {
    // Never serialize provider errors, request bodies, phone numbers or OTPs.
    return NextResponse.json(
      {
        error: publicPhoneErrorMessage(error),
        ...(error instanceof PhoneThrottleError
          ? { retryAfterSeconds: error.retryAfterSeconds }
          : {}),
      },
      {
        status: error instanceof PhoneThrottleError ? 429 : 400,
        headers: {
          ...headers,
          ...(error instanceof PhoneThrottleError
            ? { "Retry-After": String(error.retryAfterSeconds) }
            : {}),
        },
      },
    );
  }
}
