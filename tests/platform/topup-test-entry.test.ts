import test from "node:test";
import assert from "node:assert/strict";
import { topupTestEntry } from "../../src/server/topup-test-entry";
import { isolatedV30Transport } from "../../src/server/isolated-v30-transport";

const now = Date.parse("2026-11-23T08:30:00Z");
const origin = "https://docked.com.au";
const url = origin + "/profile/qa_topups";
const owner = "12345678-1111-4222-8333-123456789abc";
const account = { user: { id: owner }, aal: "aal2", role: "owner" };
const email = "docked-preview-public-member-abcdef@example.invalid";
const env = {
  SITE_URL: origin,
  VERCEL_ENV: "production",
  VERCEL_PROJECT_ID: "prj_l0rpVDPRuIRp9UcBUkudeyUK5yST",
  VERCEL_ORG_ID: "team_tf6xweKKyVCj9bTppUKttJ4l",
  DOCKED_TOPUP_TEST_TARGET:
    "https://docked-preview-fixture-briant-s-projects.vercel.app",
  DOCKED_TOPUP_TEST_OWNER: owner,
  DOCKED_TOPUP_TEST_EMAIL: email,
  DOCKED_TOPUP_TEST_KEY: "1".repeat(64),
  DOCKED_TOPUP_TEST_FROM: new Date(now).toISOString(),
  DOCKED_TOPUP_TEST_UNTIL: new Date(now + 7200000).toISOString(),
  DOCKED_TOPUP_TEST_OIDC:
    "fixture." +
    Buffer.from(JSON.stringify({ exp: now / 1000 + 7200 })).toString(
      "base64url",
    ) +
    ".fixture",
};
const post = new Request(url, { method: "POST", headers: { origin } });
async function enter() {
  const r = await topupTestEntry(post, env, async () => account, now);
  assert.equal(r.status, 303);
  assert.equal(r.headers.get("location"), origin + "/app/login");
  const cookie = r.headers.get("set-cookie")!;
  assert.match(cookie, /Secure; HttpOnly; SameSite=Strict/);
  return cookie.split(";")[0];
}
test("only the bound MFA Owner can enter the fixed active window by same-origin POST", async () => {
  for (const invalid of [
    { ...account, role: "member" },
    { ...account, aal: "aal1" },
    { ...account, user: { id: "different" } },
  ]) {
    assert.equal(
      (await topupTestEntry(post, env, async () => invalid, now)).status,
      404,
    );
  }
  for (const override of [
    { DOCKED_TOPUP_TEST_TARGET: origin },
    { DOCKED_TOPUP_TEST_OIDC: "expired" },
    { DOCKED_TOPUP_TEST_UNTIL: new Date(now + 7200001).toISOString() },
  ]) {
    assert.equal(
      (
        await topupTestEntry(
          post,
          { ...env, ...override },
          async () => account,
          now,
        )
      ).status,
      404,
    );
  }
  assert.equal(
    (
      await topupTestEntry(
        new Request(url, { method: "POST" }),
        env,
        async () => account,
        now,
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await topupTestEntry(new Request(url), env, async () => account, now)
    ).headers.has("set-cookie"),
    false,
  );
  await enter();
});
test("only the test account can log in and only its Preview cookies travel upstream", async () => {
  const marker = await enter();
  let calls = 0;
  const forward: typeof fetch = async (url, init) => {
    calls++;
    assert.equal(String(url), env.DOCKED_TOPUP_TEST_TARGET + "/api/auth");
    const h = new Headers(init!.headers);
    assert.equal(h.get("cookie"), "sb-bckkllmndoxzpzdqrevb-auth-token=qa");
    assert.equal(h.get("authorization"), null);
    return new Response("ok");
  };
  for (const [candidate, expected] of [
    ["wrong@example.invalid", 403],
    [email, 200],
  ] as const) {
    const req = new Request(origin + "/api/auth", {
      method: "POST",
      headers: {
        origin,
        authorization: "Bearer fixture",
        cookie:
          marker +
          "; sb-bckkllmndoxzpzdqrevb-auth-token=qa; sb-pojoymtniryarxxunyvz-auth-token=real",
      },
      body: JSON.stringify({ action: "login", email: candidate }),
    });
    assert.equal(
      (await isolatedV30Transport(req, env, forward, now))?.status,
      expected,
    );
  }
  assert.equal(calls, 1);
});
test("test expiry, unconfigured deployments, unauthorised actions and stale markers fail closed", async () => {
  const cookie = await enter();
  const unreachable: typeof fetch = async () => {
    assert.fail("unexpected upstream call");
  };
  const r = (path: string, marker = cookie) =>
    new Request(origin + path, {
      method: "POST",
      headers: { origin, cookie: marker },
    });
  assert.equal(
    (
      await isolatedV30Transport(
        r("/api/store/google/commercial"),
        env,
        unreachable,
        now + 7200000,
      )
    )?.status,
    503,
  );
  assert.equal(
    (
      await isolatedV30Transport(
        r("/api/store/google/commercial"),
        {},
        unreachable,
        now,
      )
    )?.status,
    503,
  );
  assert.equal(
    (
      await isolatedV30Transport(
        r("/api/store/google/commercial", cookie + "x"),
        env,
        unreachable,
        now,
      )
    )?.status,
    503,
  );
  for (const path of [
    "/api/admin/operations",
    "/api/auth/phone",
    "/api/store/google/notifications",
    "/api/packs",
  ]) {
    assert.equal(
      (await isolatedV30Transport(r(path), env, unreachable, now))?.status,
      403,
    );
  }
  assert.equal(
    await isolatedV30Transport(
      new Request(origin + "/app"),
      env,
      unreachable,
      now,
    ),
    null,
  );
});
