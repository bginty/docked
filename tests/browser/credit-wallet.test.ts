import { expect, test, type Page } from "@playwright/test";
import { readFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

const member = "00000000-0000-4000-8000-000000000250";
const products = [700, 1900, 4900, 9900].map((credits) => ({
  id: `docked_credits_${credits}_v1`,
  credits,
  audCents: credits,
}));
const bundles = new Map<string, string>();
const css =
  [
    ...readFileSync("src/app/layout.tsx", "utf8").matchAll(
      /import "\.\/([^"\n]+\.css)"/g,
    ),
  ]
    .map((m) => readFileSync("src/app/" + m[1], "utf8"))
    .join("\n") + readFileSync("src/app/test-wallet.css", "utf8");

async function walletFixture(
  page: Page,
  { platform = "android", pending = false, candidate = false } = {},
) {
  const nativeCatalogue = [
    ...products,
    { id: "docked_credits_25000_v1", credits: 25000, audCents: 25000 },
  ];
  const approved = candidate ? nativeCatalogue : products;
  let purchasedCredits = 0;
  const calls: string[] = [];
  let balance = 375,
    launches = 0,
    release = () => {};
  const verification = new Promise<void>((resolve) => {
    release = resolve;
  });
  const native = `
    let listener;
    const products = ${JSON.stringify(nativeCatalogue)};
    export const Capacitor = { isNativePlatform: () => ${platform === "android"}, getPlatform: () => "${platform}", isPluginAvailable: () => false };
    export function registerPlugin() { return {
      capabilities: async () => ({enabled:true,environment:"commercial"}),
      products: async () => ({products:products.map(p => ({...p, name:"credits", offers:[{token:"offer",currency:"AUD",price:"A$"+(p.audCents/100).toFixed(2),priceMicros:p.audCents*10000,purchaseOptionId:"buy-au",discount:false}]}))}),
      reconcile: async () => ({purchases:[]}),
      addListener: async (event,cb) => { if(event==="purchasesUpdated") listener=cb; return {remove:async()=>{}}; },
      purchase: async ({productId}) => { await window.checkoutLaunch(productId); listener({responseCode:0,purchases:[{token:"local-fixture-token"}]}); }
    }; }
  `;
  const resolve = createRequire(path.resolve("package.json")).resolve;
  let script = bundles.get(platform);
  if (!script) {
    script = await bundleCommunityFixture("tests/fixtures/commercial-member.tsx", {
      [resolve("@capacitor/core")]: native,
    });
    bundles.set(platform, script);
  }
  await page.exposeFunction("checkoutLaunch", (id: string) => {
    const product = approved.find((p) => p.id === id);
    expect(product).toBeTruthy();
    purchasedCredits = product!.credits;
    launches++;
  });
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    const wallet = {
      balance,
      spendable: balance,
      held: 0,
      reviewRequired: false,
    };
    const history =
      balance === 375
        ? []
        : [
            {
              id: "journal",
              at: "2026-12-06T00:00:00Z",
              label: "Google Play credit purchase",
              change: purchasedCredits,
            },
          ];
    if (url.pathname === "/api/store/google/commercial") {
      if (route.request().method() === "POST") {
        calls.push("receipt");
        expect(route.request().postDataJSON()).toEqual({
          token: "local-fixture-token",
        });
        await verification;
        if (pending) return route.fulfill({ json: { state: "PENDING" } });
        balance = 375 + purchasedCredits;
        return route.fulfill({ json: { state: "PURCHASED" } });
      }
      const view = url.searchParams.get("view") ?? "session";
      calls.push(view);
      return route.fulfill({
        json: {
          member,
          environment: "commercial",
          accountBinding: "a".repeat(64),
          wallet,
          history,
          products: view === "packs" ? [] : approved,
          packs: [],
          next: null,
        },
      });
    }
    if (url.pathname === "/local-identity")
      return route.fulfill({ json: { member } });
    if (url.pathname === "/api/workspace-wallet")
      return route.fulfill({
        json: {
          state: {
            member,
            environment: "commercial",
            wallet,
            packs: [],
            unopened: 0,
            openedPacks: 0,
          },
        },
      });
    if (url.pathname === "/api/sports-beta")
      return route.fulfill({ json: { allowed: ["afl", "nrl"] } });
    if (url.pathname.startsWith("/api/"))
      return route.fulfill({ status: 404, json: {} });
    if (url.pathname === "/fixture.js")
      return route.fulfill({ contentType: "text/javascript", body: script });
    if (url.pathname === "/fixture.css")
      return route.fulfill({ contentType: "text/css", body: css });
    if (/^\/(brand|fonts|images|icons)\/[\w./-]+$/.test(url.pathname)) {
      try {
        return await route.fulfill({
          path: path.resolve("public", "." + url.pathname),
        });
      } catch {
        return route.fulfill({ status: 404 });
      }
    }
    if (url.pathname !== "/fantasy/test-wallet")
      return route.fulfill({ status: 404 });
    return route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><body class="fantasy-mode"><div id="fixture-root"></div><script src="/fixture.js"></script></body></html>',
    });
  });
  await page.goto("https://wallet.test/fantasy/test-wallet");
  return { calls, release, launches: () => launches };
}

for (const width of [320, 390, 1280]) {
  test(`wallet shows the four live-sized options without horizontal overflow at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 320 ? 702 : 844 });
    await walletFixture(page);
    for (const p of products)
      await expect(
        page.getByRole("button", {
          name: `${p.credits.toLocaleString("en-AU")} Docked Credits $${(p.audCents / 100).toFixed(2)}`,
          exact: true,
        }),
      ).toBeEnabled();
    await expect(page.getByText(/Prices in AUD/)).toBeVisible();
    await expect(page.locator(".credit-options strong")).toHaveText(["$7.00", "$19.00", "$49.00", "$99.00"]);
    await expect(page.getByText(/25,000 Docked Credits/)).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    if (process.env.DOCKED_WALLET_SCREENSHOTS) {
      mkdirSync(process.env.DOCKED_WALLET_SCREENSHOTS, { recursive: true });
      await page.screenshot({
        path: path.join(
          process.env.DOCKED_WALLET_SCREENSHOTS,
          `wallet-${width}.png`,
        ),
      });
    }
  });
}

test("one Google checkout waits for settlement and refreshes balance and history", async ({
  page,
}) => {
  const flow = await walletFixture(page);
  const buy = page.getByRole("button", { name: /700 Docked Credits \$7.00/ });
  await buy.evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  await expect
    .poll(() => flow.calls.filter((c) => c === "receipt").length)
    .toBe(1);
  await expect(buy).toBeDisabled();
  await expect(
    page.getByRole("status").filter({ hasText: /verifying/i }),
  ).toBeVisible();
  await expect(page.getByText("1,075", { exact: true })).toHaveCount(0);
  flow.release();
  await expect(page.locator("#credit-history")).toContainText("+700");
  await expect(
    page.getByRole("region", { name: "Credits balance" }),
  ).toContainText("1,075");
  expect(flow.launches()).toBe(1);
  expect(flow.calls).not.toContain("packs");
});

test("a pending payment keeps checkout paused while the member checks its status", async ({
  page,
}) => {
  const flow = await walletFixture(page, { pending: true });
  await page
    .getByRole("button", { name: /700 Docked Credits \$7.00/ })
    .click();
  flow.release();
  await expect(
    page.getByText("Payment is pending. Check purchases for an update."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /700 Docked Credits \$7.00/ }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Check purchases", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("region", { name: "Credits balance" }),
  ).toContainText("375");
  expect(flow.launches()).toBe(1);
});

test("a fixture-approved $250 AUD package shows its exact price and credits the verified amount", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const flow = await walletFixture(page, { candidate: true });
  const offer = page.getByRole("button", { name: /25,000 Docked Credits \$250.00/ });
  await expect(offer).toBeEnabled();
  if (process.env.DOCKED_WALLET_SCREENSHOTS) {
    mkdirSync(process.env.DOCKED_WALLET_SCREENSHOTS, { recursive: true });
    await offer.scrollIntoViewIfNeeded();
    await page.screenshot({
      path: path.join(process.env.DOCKED_WALLET_SCREENSHOTS, "wallet-250-fixture-390.png"),
    });
  }
  await offer.click();
  flow.release();
  await expect(
    page.getByRole("region", { name: "Credits balance" }),
  ).toContainText("25,375");
  await expect(page.locator("#credit-history")).toContainText("+25,000");
  expect(flow.launches()).toBe(1);
});

test("browser wallet explains app checkout and cannot start a payment", async ({
  page,
}) => {
  const flow = await walletFixture(page, { platform: "web" });
  await expect(
    page.getByRole("link", { name: "Google Play", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "App Store", exact: true }),
  ).toBeVisible();
  expect(flow.calls).toEqual(["wallet-activity"]);
  expect(flow.launches()).toBe(0);
});
