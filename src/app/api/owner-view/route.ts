import { directAlertHref } from "@/core/direct-chat-link";
import { NextResponse } from "next/server";
import { publicCustomersEnabled } from "@/core/public-customer";
import { ownerViewBinding, ownerViewCookie } from "@/core/owner-view";
import { requireRole, sameOrigin } from "@/server/auth";
import { tradeAlertLink } from "@/core/trade-alert-link";
export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  if (!sameOrigin(request) || !publicCustomersEnabled())
    return new Response(null, { status: 403, headers });
  const params = new URL(request.url).searchParams;
  const mode = params.get("mode");
  if (mode !== "customer" && mode !== "owner" && mode !== "quick")
    return new Response(null, { status: 400, headers });
  const who = await requireRole(["owner"]).catch(() => null);
  if (!who?.postBetaOwner) return new Response(null, { status: 403, headers });
  const dedicatedStaff = mode === "owner" &&
    process.env.DOCKED_HOSTED_PRODUCTION === "true" &&
    process.env.SITE_URL === "https://docked.com.au";
  const customerDestination = directAlertHref(params.get("direct")) ?? tradeAlertLink(params.get("offerRoom"), params.get("focus")) ?? "/app";
  const response = NextResponse.redirect(
    dedicatedStaff
      ? new URL("https://staff.docked.com.au/admin/operations")
      : new URL(mode === "customer" ? customerDestination : "/admin/operations", request.url),
    { status: 303, headers },
  );
  response.cookies.set(
    ownerViewCookie,
    mode === "customer" ? ownerViewBinding(who.user.id, who.sessionId) : "",
    {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: new URL(request.url).protocol === "https:",
      ...(mode !== "customer" ? { maxAge: 0 } : {}),
    },
  );
  return response;
}
