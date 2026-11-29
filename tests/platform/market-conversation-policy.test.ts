import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReleasePolicyPage } from "../../src/components/release-policy-page";

test("private pricing and reporting notices follow the conversation release", () => {
  const previous = process.env.DOCKED_MARKET_CONVERSATIONS;
  const page = (id: string) =>
    renderToStaticMarkup(createElement(ReleasePolicyPage, { id }));
  try {
    for (const enabled of [false, true]) {
      process.env.DOCKED_MARKET_CONVERSATIONS = String(enabled);
      const commercial = page("commercial-policy");
      const privacy = page("privacy");
      assert.equal(
        commercial.includes("private price lasts up to 24 hours"),
        enabled,
      );
      assert.equal(
        commercial.includes("The other member must accept"),
        enabled,
      );
      assert.equal(
        privacy.includes("Reporting sends the selected message"),
        enabled,
      );
      assert.equal(
        commercial.includes("The buyer pays the listed price."),
        true,
      );
      assert.equal(
        commercial.includes("Packs and public marketplace listings"),
        enabled,
      );
      assert.equal(
        page("refund-policy").includes("Marketplace supplement"),
        false,
      );
    }
  } finally {
    if (previous === undefined) delete process.env.DOCKED_MARKET_CONVERSATIONS;
    else process.env.DOCKED_MARKET_CONVERSATIONS = previous;
  }
});
