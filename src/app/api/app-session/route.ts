import { NextResponse } from "next/server";
import { appViewer } from "@/server/app-view";
import { appOnboardingState } from "@/server/app-onboarding";
import { publicCustomersEnabled } from "@/core/public-customer";
import { verifiedPhone } from "@/core/public-phone";
import { withMemberReadTiming, type MeasureRead } from "@/server/member-read-timing";
const headers = { "Cache-Control": "private, no-store" };
export async function GET() {
  return withMemberReadTiming(checkSession);
}
async function checkSession(measure: MeasureRead) {
  try {
    const { who, configured } = await measure("session", appViewer);
    if (!configured)
      return NextResponse.json(
        { error: "Account service unavailable" },
        { status: 503, headers },
      );
    if (!who) return NextResponse.json({ authenticated: false }, { headers });
    if (who.postBetaOwner)
      return NextResponse.json(
        {
          authenticated: true,
          onboardingRequired: false,
          ownerAccess: !who.customerView,
        },
        { headers },
      );
    const state = await measure("onboarding", () => appOnboardingState(who.user.id));
    return NextResponse.json(
      {
        authenticated: true,
        onboardingRequired:
          !state.completed ||
          state.legalRequired ||
          (publicCustomersEnabled() && !verifiedPhone(who.user)),
      },
      { headers },
    );
  } catch {
    return NextResponse.json(
      { error: "Session could not be checked" },
      { status: 503, headers },
    );
  }
}
