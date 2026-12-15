import assert from "node:assert/strict";
import test from "node:test";
import { customerRequestOrigin, legacyWebsiteRedirect } from "../../src/core/customer-origin";

const installed = "https://docked.com.au";
const primary = "dynastydeck.com";
const live = {
  APP_ENV: "production", DOCKED_HOSTED_PRODUCTION: "true", DOCKED_RELEASE_CHANNEL: "stable",
  SITE_URL: installed, DYNASTY_WEB_HOST: primary,
};
test("customer traffic selects only the exact host of the approved deployment", () => {
  assert.equal(customerRequestOrigin(installed, primary, live), "https://" + primary);
  for (const host of [null, "docked.com.au", "www.dynastydeck.com", "dynastydeck.com.au", "staff.docked.com.au", "dynastydeck.com:8080", "dynastydeck.com.example.org", "dynastydeck.com,other.example"]) {
    assert.equal(customerRequestOrigin(installed, host, live), installed);
  }
  for (const key of Object.keys(live)) {
    assert.equal(customerRequestOrigin(installed, primary, {...live, [key]: undefined}), installed);
  }
  assert.equal(customerRequestOrigin("https://review.example", primary, live), "https://review.example");
});

test("old public links move to the same Dynasty page without moving app or service requests", () => {
  const enabled = { ...live, DYNASTY_PRIMARY: "true" };
  function route(path: string, host = "docked.com.au", method = "GET", extra: Record<string,string> = {}, env = enabled) {
    return legacyWebsiteRedirect({method, headers: new Headers({ host, ...extra }), url: installed + path}, env)?.href;
  }
  assert.equal(route("/"), "https://dynastydeck.com/");
  assert.equal(route("/how-to-play?sport=afl", "www.docked.com.au", "HEAD"), "https://dynastydeck.com/how-to-play?sport=afl");
  assert.equal(route("/privacy"), "https://dynastydeck.com/privacy");
  assert.equal(route("/privacy", undefined, "GET", {"sec-fetch-site":"same-origin"}), undefined);
  for (const path of ["/app", "/home", "/app/signup", "/fantasy/play", "/auth/verify?token_hash=abc", "/auth/callback", "/api/store/apple/scheduled", "/staff", "/admin", "/reset-password", "/referrals/unsubscribe", "/.well-known/apple-app-site-association", "/sw.js", "//example.org/"]) {
    assert.equal(route(path), undefined, path);
  }
  for (const host of ["dynastydeck.com", "docked.com.au.evil", "staff.docked.com.au", "host.vercel.app"]) assert.equal(route("/", host), undefined);
  assert.equal(route("/", undefined, "POST"), undefined);
  assert.equal(route("/", undefined, "GET", {rsc:"1"}), undefined);
  assert.equal(route("/", undefined, "GET", {}, {...enabled, DYNASTY_PRIMARY:"false"}), undefined);
});
