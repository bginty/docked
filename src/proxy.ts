import { createServerClient } from "@supabase/ssr";
import {
  assertPackHostedAcceptance,
  packAcceptancePathAllowed,
} from "@/core/pack-hosted-acceptance.mjs";
import { NextResponse, type NextRequest } from "next/server";
import { legacyWebsiteRedirect } from "@/core/customer-origin";
import { authCookieOptions } from "@/core/auth-cookies";
import { assertDeploymentEnvironment } from "@/core/deployment-environment";
import { retiredProductPath } from "@/core/retired-product";
import { isolatedV30Transport } from "@/server/isolated-v30-transport";
import { rejectedSessionCookies } from "@/core/rejected-session-cookies";
import { documentScriptPolicy } from "@/core/document-script-policy";
import { memberReturnPath } from "@/core/member-access-recovery";
import {
  appleReviewOrigin,
  appleReviewProject,
  firstPartyApplePreview,
} from "@/core/isolated-public-preview.mjs";
import type { CookieOptions } from "@supabase/ssr";
export async function proxy(request: NextRequest) {
  const { nonce, policy } = documentScriptPolicy();
  function forward() {
    // Copy after any session refresh so Server Components see the new cookies.
    const headers = new Headers(request.headers);
    headers.set("Content-Security-Policy", policy);
    headers.set("x-docked-script-nonce", nonce);
    return NextResponse.next({ request: { headers } });
  }
  const response = await handleRequest(request, forward);
  // An isolated hosted session carries the policy paired with its own HTML.
  if (!response.headers.has("Content-Security-Policy"))
    response.headers.set("Content-Security-Policy", policy);
  return response;
}
async function handleRequest(request: NextRequest, forward: () => NextResponse) {
  const appleReview = firstPartyApplePreview(process.env);
  if (appleReview !== (request.nextUrl.origin === appleReviewOrigin))
    return new NextResponse(null, {
      status: 404,
      headers: { "Cache-Control": "private, no-store" },
    });
  if (
    assertPackHostedAcceptance(process.env) &&
    !packAcceptancePathAllowed(request.nextUrl.pathname, request.method)
  )
    return new NextResponse(null, {
      status: 404,
      headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
    });
  const isolated = await isolatedV30Transport(request, process.env);
  if (isolated) return isolated;
  if (
    request.nextUrl.pathname.startsWith("/_next/") ||
    request.nextUrl.pathname.startsWith("/brand/") ||
    request.nextUrl.pathname === "/favicon.ico"
  )
    return forward();
  assertDeploymentEnvironment(process.env);
  const website = legacyWebsiteRedirect(request, process.env);
  if (website) return NextResponse.redirect(website, {
    status: 308,
    headers: { "Cache-Control": "private, no-store" },
  });
  if (
    (request.method === "GET" || request.method === "HEAD") &&
    [
      "/.well-known/apple-app-site-association",
      "/.well-known/docked-apple-review",
    ].includes(request.nextUrl.pathname)
  ) {
    // Association and isolated startup metadata are read before a member signs in.
    return forward();
  }
  if (retiredProductPath(request.nextUrl.pathname)) {
    const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
    return request.nextUrl.pathname.startsWith("/api/")
      ? NextResponse.json(
          { error: "This service has been retired.", code: "PRODUCT_RETIRED" },
          { status: 410, headers },
        )
      : new NextResponse(
          '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Docked · Page retired</title><main><h1>This page has been retired</h1><p>Docked is now a fantasy sports card platform.</p><a href="/">Open Docked</a></main></html>',
          {
            status: 410,
            headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
          },
        );
  }
  let response = forward();
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  )
    return response;
  const originalNames = request.cookies.getAll().map(({ name }) => name);
  const pendingCookies = new Map<
    string,
    { name: string; value: string; options: CookieOptions }
  >();
  const client = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (items) => {
          items.forEach(({ name, value }) => request.cookies.set(name, value));
          response = forward();
          items.forEach(({ name, value, options }) =>
            pendingCookies.set(name, {
              name,
              value,
              options: authCookieOptions(options),
            }),
          );
        },
      },
    },
  );
  const result = await client.auth
    .getUser()
    .catch((error: unknown) => ({ error }));
  if (
    appleReview &&
    result.error &&
    originalNames.some((name) =>
      new RegExp(`^sb-${appleReviewProject}-auth-token(?:\\.\\d+)?$`).test(name),
    ) &&
    !rejectedSessionCookies(
      result.error,
      originalNames,
      process.env.NEXT_PUBLIC_SUPABASE_URL,
    ).length
  )
    return new NextResponse("Review session could not be verified.", {
      status: 503,
      headers: { "Cache-Control": "private, no-store" },
    });
  if (appleReview && "data" in result && result.data.user) {
    const { appleReviewTransportAllowed } =
      await import("@/server/apple-review-transport");
    if (
      !(await appleReviewTransportAllowed(
        request.nextUrl.origin,
        result.data.user,
      ).catch(() => false))
    ) {
      const localSignout =
        request.method === "POST" &&
        request.nextUrl.pathname === "/api/auth" &&
        Number(request.headers.get("content-length") ?? 0) <= 1024 &&
        (await request
          .clone()
          .json()
          .then(
            (body) =>
              body?.action === "logout" && (body.scope ?? "local") === "local",
          )
          .catch(() => false));
      if (!localSignout)
        return new NextResponse("Review account access unavailable.", {
          status: 403,
          headers: { "Cache-Control": "private, no-store" },
        });
    }
  }
  const rejected = rejectedSessionCookies(
    result.error,
    originalNames,
    process.env.NEXT_PUBLIC_SUPABASE_URL,
  );
  if (rejected.length) {
    for (const name of rejected) {
      request.cookies.delete(name);
      pendingCookies.set(name, {
        name,
        value: "",
        options: authCookieOptions({ path: "/", maxAge: 0 }),
      });
    }
    const path = request.nextUrl.pathname;
    if (
      request.method === "GET" &&
      /^\/(app|admin|fantasy|mfa|dashboard)(\/|$)/.test(path)
    ) {
      const login = new URL("/app/login", request.url);
      login.searchParams.set("reason", "session-expired");
      const next = memberReturnPath(
        path === "/app/login" ? request.nextUrl.searchParams.get("next")
          : path === "/app/open-trade" ? path + request.nextUrl.search : path,
      );
      if (next) login.searchParams.set("next", next);
      response = NextResponse.redirect(login);
    } else response = forward();
  }
  // Supabase can refresh/remove multiple chunks in separate callbacks. Preserve
  // every Set-Cookie, including on a redirect; never sign out other devices.
  for (const { name, value, options } of pendingCookies.values())
    response.cookies.set(name, value, options);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
export const config = { matcher: "/:path*" };
