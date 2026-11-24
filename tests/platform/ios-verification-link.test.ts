import test from "node:test";
import assert from "node:assert/strict";
import {
  iosVerificationPath,
  openIosVerification,
} from "../../src/core/native-navigation";
import { GET } from "../../src/app/.well-known/apple-app-site-association/route";
import { customerVerification } from "../../src/core/customer-verification";

test("an invalid link in Docked for iOS returns to its token-free recovery screen", async () => {
  const origin = "https://docked.com.au";
  const response = await customerVerification(
    new Request(origin + "/auth/verify", {
      headers: { "User-Agent": "AppleWebKit DockedIOS" },
    }),
    {
      enabled: true,
      origin,
      verify: async () => {
        throw Error("no token to verify");
      },
    },
  );
  assert.equal(response.status, 303);
  assert.equal(
    response.headers.get("location"),
    origin + "/auth/email-link-status?reason=invalid",
  );
});

test("an iOS WebView reload after confirmation does not replay the retained signup link", async () => {
  let stored: string | null = null;
  const tab = {
    getItem: () => stored,
    setItem: (_: string, value: string) => {
      stored = value;
    },
  };
  const first = "/auth/verify?type=signup&token_hash=" + "a".repeat(32);
  const second = first.replace(/a{32}$/, "b".repeat(32));
  assert.equal(await openIosVerification(first, true, "/app", tab), true);
  assert.match(stored ?? "", /^[a-f0-9]{64}$/);
  assert.equal(
    await openIosVerification(first, true, "/app/verify-phone", tab),
    false,
  );
  assert.equal(await openIosVerification(first, false, first, tab), false);
  assert.equal(await openIosVerification(first, false, "/app", tab), true);
  assert.equal(await openIosVerification(second, true, "/app", tab), true);
});

test("only Docked HTTPS signup confirmation enters the real iOS WebView", () => {
  const origin = "https://docked.com.au",
    token = "a".repeat(32),
    path = "/auth/verify",
    target = path + "?type=signup&token_hash=" + token;
  for (const url of [
    origin + target,
    origin + path + "?token_hash=" + token + "&type=signup",
  ])
    assert.equal(iosVerificationPath(url, origin), target);
  for (const value of [
    origin + target + "&next=/admin",
    origin + target + "#access_token=invalid",
    origin + target + "\n",
    origin + target + "&type=signup",
    origin + path + "?type=recovery&token_hash=" + token,
    "https://elsewhere.invalid" + target,
    "docked://auth/verify?type=signup&token_hash=" + token,
  ]) {
    assert.equal(iosVerificationPath(value, origin), null);
  }
  assert.equal(
    iosVerificationPath(origin + target, "https://preview.invalid"),
    null,
  );
});
test("Apple only associates the signup URL with the configured distribution prefix", async (t) => {
  const saved = process.env.DOCKED_APPLE_APP_ID_PREFIX;
  t.after(() => {
    if (saved === undefined) delete process.env.DOCKED_APPLE_APP_ID_PREFIX;
    else process.env.DOCKED_APPLE_APP_ID_PREFIX = saved;
  });
  delete process.env.DOCKED_APPLE_APP_ID_PREFIX;
  assert.deepEqual((await GET().json()).applinks.details, []);
  process.env.DOCKED_APPLE_APP_ID_PREFIX = "ABCDEFGHIJ";
  assert.deepEqual((await GET().json()).applinks.details, [
    {
      appIDs: ["ABCDEFGHIJ.au.com.docked.app"],
      components: [{ "/": "/auth/verify" }],
    },
  ]);
});
