import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import Privacy from "../../src/app/privacy/page";
import Refunds from "../../src/app/refund-policy/page";
import { legalConsentRequired } from "../../src/core/auth-readiness";

const params = Promise.resolve({});

test("Apple privacy and refunds are publicly readable, link to each other and provide real support routes", async () => {
  const searchParams = Promise.resolve({ store: "apple" });
  const privacy = renderToStaticMarkup(await Privacy({ params, searchParams }));
  const refunds = renderToStaticMarkup(await Refunds({ params, searchParams }));
  assert.match(privacy, /id="apple-purchase-notice"/);
  assert.match(privacy, /account token/);
  assert.match(
    privacy,
    /href="\/refund-policy\?store=apple#apple-purchase-notice"/,
  );
  assert.match(refunds, /href="\/privacy\?store=apple#apple-purchase-notice"/);
  assert.match(refunds, /href="https:\/\/reportaproblem\.apple\.com\/"/);
  assert.match(refunds, /href="mailto:support@docked\.com\.au"/);
  assert.match(refunds, /Australian Consumer Law/);
  assert.doesNotMatch(refunds, /Google Play credit packages are/);
  assert.doesNotMatch(privacy, /only authorised Google Play TEST checkout/);
  assert.match(refunds, /Consumer safeguards/);
  assert.doesNotMatch(privacy + refunds, /<form\b|<button\b/);
});

test("ordinary web, Google and ambiguous store URLs retain the existing legal pages", async () => {
  for (const store of [undefined, "google", ["apple", "google"]]) {
    const searchParams = Promise.resolve({ store });
    for (const page of [Privacy, Refunds]) {
      const html = renderToStaticMarkup(await page({ params, searchParams }));
      assert.doesNotMatch(html, /id="apple-purchase-notice"|\?store=apple/);
      assert.match(html, /Google/);
    }
  }
});

test("existing acceptance does not satisfy a new production terms or privacy version", () => {
  const existing = {
    ageAttested: true,
    termsVersion: "terms-1",
    privacyGranted: true,
    privacyVersion: "privacy-1",
  };
  assert.equal(
    legalConsentRequired(
      existing,
      { terms: "terms-1", privacy: "privacy-1" },
      true,
    ),
    false,
  );
  assert.equal(
    legalConsentRequired(
      existing,
      { terms: "terms-2", privacy: "privacy-1" },
      true,
    ),
    true,
  );
  assert.equal(
    legalConsentRequired(
      existing,
      { terms: "terms-1", privacy: "privacy-2" },
      true,
    ),
    true,
  );
});
