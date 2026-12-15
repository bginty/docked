import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  cardShareDomain,
  creditName,
  profileCreditName,
  supportAddress,
  supportMailto,
} from "../../src/brand/customer-brand";
import { displayOffer } from "../../src/brand/display-offer";
import { priceSuggestionText } from "../../src/core/market-conversation";
import { referralHelp } from "../../src/core/friend-dashboard";
import { prizeRewardLabel } from "../../src/core/prize-schedules";
import { PaidLaunchHome } from "../../src/components/paid-launch-home";
import {
  appleProductsWithHighValue,
  googleProductsWith500,
} from "../../src/core/commercial-billing";

const preview = process.env.NEXT_PUBLIC_DYNASTY_DECK_PREVIEW === "true";
const rebrand =
  preview || process.env.NEXT_PUBLIC_CUSTOMER_BRAND === "dynasty-deck";

test("credit labels follow the customer brand and keep the original default", () => {
  assert.equal(creditName, rebrand ? "Dynasty Credits" : "Docked Credits");
  assert.equal(profileCreditName, rebrand ? creditName : "DOCKED Credits");
  assert.equal(
    cardShareDomain("dynastydeck.com"),
    rebrand ? "dynastydeck.com" : "docked.com.au",
  );
  assert.equal(
    cardShareDomain("dynastydeck.com.example.org"),
    preview ? "dynastydeck.com" : "docked.com.au",
  );
  assert.equal(
    prizeRewardLabel({
      type: "credits",
      from: 1,
      to: 1,
      description: "Test",
      amount: 1900,
    }),
    "1,900 " + creditName,
  );
});

test("preview and future support links use the monitored address only when enabled", () => {
  const enabled =
    preview || (rebrand && process.env.NEXT_PUBLIC_DYNASTY_SUPPORT === "true");
  assert.equal(
    supportAddress,
    enabled ? "support@dynastydeck.com" : "support@docked.com.au",
  );
  assert.equal(supportMailto, "mailto:" + supportAddress);
  assert.equal(referralHelp.restricted[2], supportMailto);
  const page = renderToStaticMarkup(
    createElement(PaidLaunchHome, { canRegister: true }),
  );
  assert.ok(page.includes('href="' + supportMailto + '"'));
});

test("only structured offers get a display label, including old offers", () => {
  const original = priceSuggestionText(4900);
  assert.equal(
    original,
    "Would you accept 4,900 Docked Credits for this card?",
  );
  assert.equal(
    displayOffer(original, 4900),
    "Would you accept 4,900 " + creditName + " for this card?",
  );
  assert.equal(displayOffer(original, 5000), original);
  assert.equal(displayOffer(original, null), original);
  assert.equal(displayOffer(null), null);
  assert.equal(
    displayOffer("I used Docked Credits", 4900),
    "I used Docked Credits",
  );
});

test("all twelve store products retain their provider ID, amount and AUD price", () => {
  for (const [platform, products] of [
    ["apple", appleProductsWithHighValue],
    ["google", googleProductsWith500],
  ] as const) {
    assert.deepEqual(
      products.map((p) => p.credits).sort((a, b) => a - b),
      [700, 1900, 4900, 9900, 25000, 50000],
    );
    for (const { id, credits, audCents } of products) {
      assert.equal(
        id,
        platform === "apple"
          ? "au.com.docked.credits" + credits + ".v1"
          : "docked_credits_" + credits + "_v1",
      );
      assert.equal(credits, audCents);
    }
  }
});
