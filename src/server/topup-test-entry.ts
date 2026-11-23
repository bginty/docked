import { createHmac } from "node:crypto";
type Environment = Record<string, string | undefined>;
type Owner = { user: { id: string }; role: string; aal: string };

const origin = "https://docked.com.au";
const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "same-origin",
  "X-Robots-Tag": "noindex",
  "X-Content-Type-Options": "nosniff",
};

export function topupTestConfig(env: Environment, now: number) {
  const target = env.DOCKED_TOPUP_TEST_TARGET ?? "";
  const key = env.DOCKED_TOPUP_TEST_KEY ?? "";
  const oidc = env.DOCKED_TOPUP_TEST_OIDC ?? "";
  const email = env.DOCKED_TOPUP_TEST_EMAIL ?? "";
  const owner = env.DOCKED_TOPUP_TEST_OWNER ?? "";
  const from = Date.parse(env.DOCKED_TOPUP_TEST_FROM ?? "");
  const until = Date.parse(env.DOCKED_TOPUP_TEST_UNTIL ?? "");
  if (
    env.VERCEL_ENV !== "production" ||
    env.SITE_URL !== origin ||
    env.VERCEL_PROJECT_ID !== "prj_l0rpVDPRuIRp9UcBUkudeyUK5yST" ||
    env.VERCEL_ORG_ID !== "team_tf6xweKKyVCj9bTppUKttJ4l" ||
    !/^https:\/\/docked-preview-[a-z0-9]+-briant-s-projects\.vercel\.app$/.test(
      target,
    ) ||
    !/^[0-9a-f]{64}$/.test(key) ||
    !/^docked-preview-public-member-[a-f0-9]+@example\.invalid$/.test(email) ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(owner) ||
    !(from <= now && now < until && until - from <= 7200000)
  )
    return null;
  try {
    const { exp } = JSON.parse(
      Buffer.from(oidc.split(".")[1], "base64url").toString(),
    );
    if (!Number.isSafeInteger(exp) || exp * 1000 < until) return null;
  } catch {
    return null;
  }
  const signature = createHmac("sha256", key)
    .update([owner, email, target, from, until].join("|"))
    .digest("hex");
  return { owner, email, target, oidc, session: "topup." + signature };
}

export async function topupTestEntry(
  request: Request,
  env: Environment,
  authenticatedOwner: () => Promise<Owner>,
  now = Date.now(),
) {
  const deny = () => new Response(null, { status: 404, headers });
  const url = new URL(request.url);
  const config = topupTestConfig(env, now);
  if (
    !config ||
    url.href !== origin + "/profile/qa_topups" ||
    !["GET", "POST"].includes(request.method)
  )
    return deny();
  if (request.method === "POST" && request.headers.get("origin") !== origin)
    return deny();
  const actor = await authenticatedOwner().catch(() => null);
  if (
    actor?.role !== "owner" ||
    actor.aal !== "aal2" ||
    actor.user.id !== config.owner
  )
    return deny();
  if (request.method === "GET") {
    return new Response(
      '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Docked test wallet</title><h1>Google Play test wallet</h1><p>Continue to the isolated wallet and sign in with the supplied test account. Confirm a purchase only when Google Play shows a test payment method.</p><form method="post"><button>Open isolated wallet</button></form></html>',
      {
        headers: {
          ...headers,
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy":
            "default-src 'none'; form-action 'self'; frame-ancestors 'none'",
        },
      },
    );
  }
  return new Response(null, {
    status: 303,
    headers: {
      ...headers,
      Location: origin + "/app/login",
      "Set-Cookie":
        "__Host-docked-v30-acceptance=" +
        config.session +
        "; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=86400",
    },
  });
}
