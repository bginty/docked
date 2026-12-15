import { productName, supportAddress } from "../brand/customer-brand";
import { boundedCommunityBody } from "./community-social";

export type RecoveryResult =
  "confirmed" | "invalid" | "unavailable" | "limited";
const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "strict-origin",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
};

function page(message: string, status: number, token?: string) {
  // The only interpolated request value has already passed the token alphabet check.
  const action = token
    ? `<form method="post" action="/auth/recovery"><input type="hidden" name="type" value="recovery"><input type="hidden" name="token_hash" value="${token}"><button type="submit">Continue to password reset</button></form>`
    : '<p><a href="/app/forgot-password">Request another reset email</a></p>';
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Reset your ${productName} password</title><style>body{font:18px system-ui;background:#0b1020;color:#f5f7fb;margin:0;padding:24px}main{max-width:560px;margin:10vh auto}button{font:inherit;padding:13px 20px;cursor:pointer;color:white;border:1px solid #258fff;border-radius:12px;background:linear-gradient(150deg,#149fff,#0060ed)}a{color:#9bdcff}p{line-height:1.6}</style></head><body><main><h1>Reset your ${productName} password</h1><p>${message}</p>${action}<p>Support: ${supportAddress}</p></main></body></html>`,
    {
      status,
      headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
    },
  );
}

/** Email clients may preview links. Only an intentional same-origin POST verifies the token. */
export async function recoveryRequest(
  request: Request,
  deps: {
    enabled: boolean;
    siteUrl: string;
    verify: (token: string) => Promise<RecoveryResult>;
  },
) {
  if (!deps.enabled)
    return page("Password recovery is temporarily unavailable.", 503);
  const url = new URL(request.url);
  const origin = new URL(deps.siteUrl).origin;
  if (url.origin !== origin)
    return page(`Open this link on the ${productName} website.`, 403);
  let fields: URLSearchParams;
  if (request.method === "GET" || request.method === "HEAD")
    fields = url.searchParams;
  else if (request.method === "POST") {
    if (
      request.headers.get("origin") !== origin ||
      request.headers.get("content-type")?.split(";", 1)[0].trim() !==
        "application/x-www-form-urlencoded"
    )
      return page(
        `Reopen your original ${productName} recovery email and try again.`,
        403,
      );
    try {
      fields = new URLSearchParams(
        new TextDecoder("utf-8", { fatal: true }).decode(
          await boundedCommunityBody(request, 2048),
        ),
      );
    } catch {
      return page("This recovery request is invalid.", 400);
    }
  } else return page("Method not allowed.", 405);

  const token = fields.get("token_hash");
  if (
    fields.getAll("token_hash").length !== 1 ||
    fields.getAll("type").length !== 1 ||
    fields.get("type") !== "recovery" ||
    !token ||
    !/^[a-zA-Z0-9_-]{20,256}$/.test(token)
  )
    return page("This recovery link is invalid.", 400);
  if (request.method === "HEAD")
    return new Response(null, { status: 200, headers });
  if (request.method === "GET")
    return page(
      "Continue to choose a new password in this browser.",
      200,
      token,
    );
  const result = await deps.verify(token).catch(() => "unavailable");
  if (result === "confirmed")
    return new Response(null, {
      status: 303,
      headers: { ...headers, Location: origin + "/app/reset-password" },
    });
  if (result === "limited")
    return page(
      "Too many attempts. Wait a few minutes before trying again.",
      429,
    );
  if (result === "invalid")
    return page(
      "This reset link has expired or was already used. Open your newest reset email or request a fresh link.",
      400,
    );
  return page(`${productName} could not confirm this reset. Try again shortly.`, 503);
}
