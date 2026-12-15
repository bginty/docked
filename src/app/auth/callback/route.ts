import { NextResponse } from "next/server";
import { authClient } from "@/server/auth";
import { requestSiteUrl } from "@/server/config";
import { scheduleOnboarding } from "@/server/onboarding";
import { recordAnalytics } from "@/server/analytics";
import {
  appAuthCallbackDestination,
  isPendingEmailChange,
} from "@/core/app-auth";
import { isEmailOwnershipVerified } from "@/core/auth-policy";
export async function GET(request: Request) {
  const url = new URL(request.url);
  if (isPendingEmailChange(url.searchParams))
    return NextResponse.redirect(
      new URL("/app/email-change-pending", requestSiteUrl(request)),
    );
  const c = await authClient();
  const code = url.searchParams.get("code");
  if (c && code) {
    const { error } = await c.auth.exchangeCodeForSession(code);
    if (!error) {
      const {
        data: { user },
      } = await c.auth.getUser();
      if (user && isEmailOwnershipVerified(user)) {
        await recordAnalytics(user.id, "email_verified", undefined, true);
        await scheduleOnboarding(user.id);
      }
      return NextResponse.redirect(
        new URL(
          appAuthCallbackDestination(url.searchParams.get("next")),
          requestSiteUrl(request),
        ),
      );
    }
  }
  return NextResponse.redirect(
    new URL(
      url.searchParams.get("next")?.startsWith("/app/")
        ? "/app/link-expired"
        : "/login?error=verification",
      requestSiteUrl(request),
    ),
  );
}
