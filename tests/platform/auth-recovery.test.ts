import { test } from "node:test";
import assert from "node:assert/strict";
import {
  recoveryRequest,
  type RecoveryResult,
} from "../../src/core/auth-recovery";

const origin = "https://docked-production-fixture.vercel.app";
const token = "pkce_" + "a".repeat(64);
const link = origin + "/auth/recovery?type=recovery&token_hash=" + token;
const post = (
  body = new URLSearchParams({ type: "recovery", token_hash: token }),
  from = origin,
) =>
  new Request(origin + "/auth/recovery", {
    method: "POST",
    headers: { Origin: from },
    body,
  });

test("mail previews leave the token unused and a fresh browser can finish on the same origin", async () => {
  let calls = 0;
  const deps = {
    enabled: true,
    siteUrl: origin,
    verify: async (value: string): Promise<RecoveryResult> => {
      assert.equal(value, token);
      return ++calls === 1 ? "confirmed" : "invalid";
    },
  };
  for (const method of ["GET", "GET", "HEAD", "OPTIONS"]) {
    const result = await recoveryRequest(new Request(link, { method }), deps);
    assert.equal(result.status, method === "OPTIONS" ? 405 : 200);
    assert.equal(result.headers.get("location"), null);
    assert.match(result.headers.get("cache-control")!, /no-store/);
    assert.equal(result.headers.get("referrer-policy"), "strict-origin");
    assert.match(
      result.headers.get("content-security-policy")!,
      /form-action 'self';/,
    );
    if (method === "GET") assert.match(await result.text(), /method="post"/);
  }
  assert.equal(calls, 0);
  const result = await recoveryRequest(post(), deps);
  assert.equal(result.status, 303);
  assert.equal(result.headers.get("location"), origin + "/app/reset-password");
  const used = await recoveryRequest(post(), deps);
  assert.equal(used.status, 400);
  assert.match(await used.text(), /expired or was already used/);
});
test("unavailable, rate-limited and disabled recovery never give a success redirect", async () => {
  for (const outcome of ["limited", "unavailable"] as const) {
    const r = await recoveryRequest(post(), {
      enabled: true,
      siteUrl: origin,
      verify: async () => outcome,
    });
    assert.equal(r.status, outcome === "limited" ? 429 : 503);
    assert.equal(r.headers.get("location"), null);
    assert.doesNotMatch(await r.text(), new RegExp(token));
  }
  const disabled = await recoveryRequest(post(), {
    enabled: false,
    siteUrl: origin,
    verify: () => assert.fail(),
  });
  assert.equal(disabled.status, 503);
});
test("recovery rejects cross-origin, duplicated, wrong-action and oversized requests before continuation", async () => {
  let calls = 0;
  for (const request of [
    post(undefined, "https://attacker.invalid"),
    new Request(link.replace(origin, "https://attacker.invalid")),
    post(
      new URLSearchParams(
        "type=recovery&token_hash=" + token + "&token_hash=" + token,
      ),
    ),
    post(new URLSearchParams({ type: "invite", token_hash: token })),
    post(
      new URLSearchParams({
        type: "recovery",
        token_hash: "<script>alert(1)</script>",
      }),
    ),
    post(
      new URLSearchParams({ type: "recovery", token_hash: "a".repeat(4000) }),
    ),
    new Request(link, {
      method: "POST",
      body: "type=recovery&token_hash=" + token,
    }),
  ]) {
    const r = await recoveryRequest(request, {
      enabled: true,
      siteUrl: origin,
      verify: async () => {
        calls++;
        return "confirmed";
      },
    });
    assert.ok(r.status >= 400);
    assert.equal(r.headers.get("location"), null);
  }
  assert.equal(calls, 0);
});
