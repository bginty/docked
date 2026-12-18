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
  assert.doesNotMatch(html, /15 free|Start for free|Play for free|dh-welcome/);
  assert.match(html, /id="packs"/);
  assert.match(html, /registration is not open yet/);
  assert(
    !/free Starter|earn daily|Trade with fellow|invitation-only beta|fictional player/i.test(
      html,
    ),
  );
  assert.match(html, /href="\/app\/login"/);
  assert.match(html, /Beta credits, cards and packs do not transfer/);
});

test("open landing promotes free play and links to pricing without a price table", () => {
  const html = renderToStaticMarkup(
    createElement(PaidLaunchHome, { canRegister: true }),
  );
  assert.match(html, /href="\/app\/signup"/);
  assert.equal(html.match(/data-tier="CORE"/g)?.length, 3);
  assert.match(html, /15 free<\/em> Core packs/);
  assert.match(html, /5 packs per sport/);
  assert.match(html, /9 cards per pack/);
  assert.match(html, /3 free Core cards in each sport every 24 hours/);
  assert.match(html, /Core team in Aussie Rules or Rugby League/);
  assert.match(html, /Fast bank withdrawals/);
  assert.ok(html.includes("<p>Withdraw eligible funds straight to your bank.</p>"));
  assert.doesNotMatch(html, /business days?|instant withdrawals?/i);
  assert.doesNotMatch(html, /Credit top-ups|dh-top-ups|dh-pack-prices|\$\d|\d credits/i);
  if (dynastyDeckBrand) {
    assert.match(html, /compete for free across three sports/);
    assert.match(html, /Already a member\? <a href="\/app\/login">Log in as usual<\/a>/);
    assert.doesNotMatch(html.replace(/<[^>]*>/g, ""), /\bDocked\b/i);
  }
  for (const text of [
    "Aussie Rules",
    "Rugby League",
    "American Football",
    "top-ups are for in-app spending only",
    "eligible completed card sales and funded cash prizes",
    "eligible Australian residents aged 18+",
    "verify their email",
    "Australian mobile",
    "How to play",
    "does not claim endorsement",
  ])
    assert(html.includes(text), text);
  assert.doesNotMatch(html, /GST included|dh-play-note|Use <b>Market<\/b>/);
  assert(!html.includes("NBA"));
  assert(!html.includes("Marketplace trading and swaps are unavailable"));
  for (const href of [
    "/fantasy/cards?tab=packs",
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
