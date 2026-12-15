import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PaidLaunchHome } from "../../src/components/paid-launch-home";
import { dynastyDeckBrand, dynastyDeckPreview } from "../../src/brand/customer-brand";

test("closed launch landing offers no registration or beta-advantage promises", () => {
  const html = renderToStaticMarkup(
    createElement(PaidLaunchHome, { canRegister: false }),
  );
  assert(!html.includes('href="/app/signup"'));
  assert(!html.includes("get free Core packs"));
  assert.match(html, /registration is not open yet/);
  assert(
    !/free Starter|earn daily|Trade with fellow|invitation-only beta|fictional player/i.test(
      html,
    ),
  );
  assert.match(html, /href="\/app\/login"/);
  assert.match(html, /Beta credits, cards and packs do not transfer/);
});

test("paid launch landing preserves product/pack prices and clear exclusions", () => {
  const html = renderToStaticMarkup(
    createElement(PaidLaunchHome, { canRegister: true }),
  );
  assert.match(html, /href="\/app\/signup"/);
  assert.match(html, /sizes="\(max-width: 670px\) 83px, 129px"/);
  if (dynastyDeckBrand) {
    assert.match(html, /free Core packs after verification/);
    assert.match(html, /Played Docked Fantasy\? <a href="\/app\/login">Log in as usual<\/a>/);
  }
  for (const text of [
    "Aussie Rules",
    "Rugby League",
    "American Football",
    "top-ups are for in-app spending only",
    "eligible completed card sales and funded cash prizes",
    "18 or older",
    "Australian mobile",
    "How to play",
    "does not claim endorsement",
  ])
    assert(html.includes(text), text);
  for (const [price, credits] of [[7, "700"], [19, "1,900"], [49, "4,900"], [99, "9,900"]]) {
    assert(html.includes(`<strong>$${price}</strong><span>${credits} <small>credits</small>`));
  }
  assert.doesNotMatch(html, /GST included|dh-play-note|Use <b>Market<\/b>/);
  for (const [tier, prices] of [["Standard", ["100", "300", "700"]], ["Premium", ["700", "1,900", "4,900"]]] as const) {
    const panel = html.split(`aria-label="${tier} pack prices">`)[1]?.split("</section>")[0];
    assert(panel);
    ["1 card", "3 cards", "9 cards"].forEach((size, i) => {
      assert(panel.includes(`<dt>${size}</dt><dd>${prices[i]} credits</dd>`));
    });
  }
  assert(!html.includes("NBA"));
  assert(!html.includes("Marketplace trading and swaps are unavailable"));
  for (const href of [
    "/how-to-play",
    "/refund-policy#pack-prices",
    "/profile/withdrawals",
    "/refund-policy",
    "/privacy",
    dynastyDeckBrand && (dynastyDeckPreview || process.env.NEXT_PUBLIC_DYNASTY_SUPPORT === "true")
      ? "mailto:support@dynastydeck.com"
      : "mailto:support@docked.com.au",
  ])
    assert(html.includes(`href="${href}"`));
});
