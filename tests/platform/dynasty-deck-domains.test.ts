import test from "node:test";
import assert from "node:assert/strict";
import { unstable_getResponseFromNextConfig as route } from "next/experimental/testing/server";
import nextConfig from "../../next.config";

test("new aliases redirect to .com with their path and referral parameters", async () => {
  for (const host of [
    "dynastydeck.com.au",
    "www.dynastydeck.com.au",
    "www.dynastydeck.com",
  ]) {
    for (const path of [
      "/",
      "/how-to-play",
      "/app/signup?ref=EXAMPLE-2026&sport=afl",
    ]) {
      const response = await route({
        url: "https://" + host + path,
        headers: { host },
        nextConfig,
      });
      assert.equal(response.status, 308);
      assert.equal(
        response.headers.get("location"),
        "https://dynastydeck.com" + path,
      );
    }
  }
});

test("the canonical, preview, old app and unrelated domains do not match the redirect", async () => {
  for (const host of [
    "dynastydeck.com",
    "docked.com.au",
    "staff.docked.com.au",
    "docked-preview.vercel.app",
    "dynastydeckXcomXau",
    "other.dynastydeck.com.au",
    "dynastydeck.com.au.example.org",
  ]) {
    const response = await route({
      url: "https://" + host + "/auth/verify",
      headers: { host },
      nextConfig,
    });
    assert.equal(response.headers.get("location"), null);
  }
});
