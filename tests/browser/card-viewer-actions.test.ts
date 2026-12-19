import { expect, test } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import { futuristicCard } from "../fixtures/futuristic-data";
import { expectedCreditName } from "./expected-brand";

// A synthetic holding of the approved Buffalo QB Legendary edition.
const card = {
  ...futuristicCard,
  id: "example-copy",
  name: "Josh Allen",
  team: "BUF",
  position: "QB",
  tier: "LEGENDARY",
  verifiedJerseyNumber: 17,
  shirt: 17,
  colour: "#00338d",
  accentColour: "#c60c30",
  serial: 12,
  max_supply: 50,
};
let script: string;
const css = [
  ...readFileSync("src/app/layout.tsx", "utf8").matchAll(
    /import "\.\/([^"\n]+\.css)"/g,
  ),
]
  .map((match) => readFileSync("src/app/" + match[1], "utf8"))
  .join("\n");
test.beforeAll(async () => {
  script = await bundleCommunityFixture("tests/fixtures/card-viewer.tsx", {
    [path.resolve("tests/fixtures/futuristic-data.ts")]:
      `export const futuristicCard = ${JSON.stringify(card)};`,
  });
});

for (const [device, width, height] of [
  ["mobile", 360, 780],
  ["desktop", 1440, 960],
] as const) {
  test(`card actions match the pack theme on ${device} and retain their eligibility states`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height });
    let restricted = false;
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (
        url.origin !== "https://fixture.invalid" ||
        route.request().method() !== "GET"
      )
        return route.abort();
      if (url.pathname === "/fixture.js")
        return route.fulfill({ contentType: "text/javascript", body: script });
      if (url.pathname === "/fixture.css")
        return route.fulfill({ contentType: "text/css", body: css });
      if (url.pathname === "/api/marketplace")
        return route.fulfill({
          json: {
            state: {
              member: "fixture-owner",
              purchaseRequired: restricted,
              offersEnabled: !restricted,
              seasonalSwaps: true,
              tradingEnabled: true,
              inventory: [card],
              swapCards: restricted ? [] : [card],
              rows: [],
              swapFee: 0,
            },
          },
        });
      if (url.pathname === "/api/fantasy/card-history")
        return route.fulfill({
          json: { season: "2026", seasons: ["2026"], rows: [] },
        });
      if (url.pathname.startsWith("/brand/"))
        return route.fulfill({
          path: path.resolve("public", "." + url.pathname),
        });
      if (url.pathname !== "/viewer")
        return route.fulfill({ status: 404, body: "" });
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><body class="fantasy-mode"><div id="fixture-root"></div><script src="/fixture.js"></script>`,
      });
    });
    async function open() {
      await page.goto("https://fixture.invalid/viewer?tier=LEGENDARY&commercial");
      await page.getByRole("button", { name: "Open card" }).click();
    }
    await open();
    const modal = page.locator("dialog.collectible-viewer");
    const actions = [
      modal.getByRole("button", { name: "Share Josh Allen" }),
      modal.getByRole("button", { name: "Sell card" }),
      modal.getByRole("button", { name: "List for swaps" }),
    ];
    await expect(actions[2]).toBeEnabled();
    const gradient =
      "linear-gradient(150deg, rgb(20, 159, 255), rgb(0, 96, 237))";
    for (const action of actions) {
      await expect(action).toHaveCSS("background-image", gradient);
      await expect(action).toHaveCSS("color", "rgb(255, 255, 255)");
      await expect(action).toHaveCSS("border-top-color", "rgb(37, 143, 255)");
      expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await expect(modal.getByRole("button", {name: "Offer this card in a swap"})).toHaveCount(0);
    await actions[2].click();
    const listing = page.getByRole("dialog", {name: "List for swaps"});
    await expect(listing.getByRole("button", {name: "List for swaps only"})).toBeEnabled();
    await listing.getByRole("button", {name: "Close panel"}).click();
    await actions[0].focus();
    await page.keyboard.press("Tab");
    await expect(actions[1]).toBeFocused();
    await expect(actions[1]).toHaveCSS("outline-style", "solid");
    await expect(actions[1]).toHaveCSS("outline-color", "rgb(136, 215, 255)");
    await page.keyboard.press("Tab");
    await expect(actions[2]).toBeFocused();
    await actions[2].evaluate((el) => (el as HTMLElement).blur());
    await page.evaluate(() => document.fonts.ready);
    const out = process.env.CARD_ACTIONS_ARTIFACT_DIR ?? info.outputDir;
    mkdirSync(out, { recursive: true });
    await modal.screenshot({
      path: path.join(out, `card-actions-${device}.png`),
      animations: "disabled",
    });
    await actions[1].click();
    await expect(
      page.getByRole("heading", { name: "Confirm listing" }),
    ).toBeVisible();
    restricted = true;
    await open();
    await expect(
      modal.getByText(
        `Buy ${expectedCreditName} in the app to unlock member trading.`,
        { exact: true },
      ),
    ).toBeVisible();
    await expect(actions[1]).toBeDisabled();
    await expect(actions[1]).toHaveCSS("opacity", "0.5");
    await expect(actions[2]).toHaveCount(0);
  });
}
