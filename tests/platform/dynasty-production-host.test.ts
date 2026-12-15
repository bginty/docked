import assert from "node:assert/strict";
import test from "node:test";
import { customerRequestOrigin } from "../../src/core/customer-origin";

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
