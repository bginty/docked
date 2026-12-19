import { expect, test, type Page } from "@playwright/test";
import { readFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import { expectedCreditName } from "./expected-brand";

const member = "00000000-0000-4000-8000-000000000250";
const nativeCatalogue = [700, 1900, 4900, 9900, 25000, 50000].map((credits) => ({
  id: `docked_credits_${credits}_v1`,
  credits,
  audCents: credits,
}));
const products = nativeCatalogue.slice(0, 4);
const initialBinding = "a".repeat(64);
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
  {
    platform = "android",
    pending = false,
    approvedCount = 4,
    holdNativeConfirmation = false,
  }: {
    platform?: "android" | "web";
    pending?: boolean;
    approvedCount?: 4 | 5 | 6;
    holdNativeConfirmation?: boolean;
  } = {},
) {
  const approved = nativeCatalogue.slice(0, approvedCount);
  let accountBinding = initialBinding;
  let purchasedCredits = 0;
  const calls: string[] = [];
  let balance = 375,
    launches = 0,
    release = () => {};
  const verification = new Promise<void>((resolve) => {
    release = resolve;
  });
  let confirm = () => {};
  const nativeConfirmation = new Promise<void>((resolve) => {
    confirm = resolve;
  });
  const native = `
    let listener;
    const products = ${JSON.stringify(nativeCatalogue)};
    export const Capacitor = { isNativePlatform: () => ${platform === "android"}, getPlatform: () => "${platform}", isPluginAvailable: () => false };
    export function registerPlugin() { return {
      capabilities: async () => ({enabled:true,environment:"commercial"}),
      products: async () => ({products:products.map(p => ({...p, name:"credits", offers:[{token:"offer-"+p.id,currency:"AUD",price:"A$"+(p.audCents/100).toFixed(2),priceMicros:p.audCents*10000,purchaseOptionId:"buy-au",discount:false}]}))}),
      reconcile: async () => ({purchases:[]}),
      addListener: async (event,cb) => { if(event==="purchasesUpdated") listener=cb; return {remove:async()=>{}}; },
      purchase: async (request) => { await window.checkoutLaunch(request); listener({responseCode:0,purchases:[{token:"local-fixture-token"}]}); }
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
  await page.exposeFunction("checkoutLaunch", async (request: { productId: string; accountBinding: string; offerToken: string }) => {
    const product = approved.find((p) => p.id === request.productId);
    expect(product).toBeTruthy();
    expect(request).toEqual({
      productId: product!.id,
      accountBinding: initialBinding,
      offerToken: "offer-" + product!.id,
    });
    purchasedCredits = product!.credits;
    launches++;
    if (holdNativeConfirmation) await nativeConfirmation;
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
          accountBinding,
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
  return {
    calls, release, confirm, launches: () => launches,
    switchAccount: () => { accountBinding = "b".repeat(64); },
  };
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
          name: `${p.credits.toLocaleString("en-AU")} ${expectedCreditName} $${(p.audCents / 100).toFixed(2)}`,
          exact: true,
        }),
      ).toBeEnabled();
    await expect(page.getByText(/Prices in AUD/)).toBeVisible();
    await expect(page.locator(".credit-options strong")).toHaveText(["$7.00", "$19.00", "$49.00", "$99.00"]);
    await expect(page.locator(".credit-options button")).toHaveCount(4);
    await expect(page.getByText(new RegExp(`(?:25,000|50,000) ${expectedCreditName}`))).toHaveCount(0);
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
  const buy = page.getByRole("button", { name: `700 ${expectedCreditName} $7.00`, exact: true });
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
    .getByRole("button", { name: `700 ${expectedCreditName} $7.00`, exact: true })
    .click();
  flow.release();
  await expect(
    page.getByText("Payment is pending. Check purchases for an update."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: `700 ${expectedCreditName} $7.00`, exact: true }),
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
  const flow = await walletFixture(page, { approvedCount: 5 });
  await expect(page.locator(".credit-options button")).toHaveCount(5);
  await expect(page.getByText(`50,000 ${expectedCreditName}`)).toHaveCount(0);
  const offer = page.getByRole("button", { name: `25,000 ${expectedCreditName} $250.00`, exact: true });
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

for (const width of [320, 390, 1280]) {
  test(`all six fixture-approved top-ups fit the wallet at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 320 ? 702 : 844 });
    await walletFixture(page, { approvedCount: 6 });
    const grid = page.locator(".credit-options");
    const offers = grid.getByRole("button");
    await expect(offers).toHaveCount(6);
    await expect(grid.locator("strong")).toHaveText([
      "$7.00", "$19.00", "$49.00", "$99.00", "$250.00", "$500.00",
    ]);
    for (const item of nativeCatalogue) {
      const label = `${item.credits.toLocaleString("en-AU")} ${expectedCreditName} $${(item.audCents / 100).toFixed(2)}`;
      await expect(grid.getByRole("button", { name: label, exact: true })).toBeEnabled();
    }
    await expect(page.getByText(/Prices in AUD/)).toHaveCount(1);
    await expect(grid).not.toContainText("A$");
    await grid.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const boxes = await offers.evaluateAll((buttons) => buttons.map((button) => {
      const rect = button.getBoundingClientRect();
      return {
        x: Math.round(rect.left), y: Math.round(rect.top),
        right: rect.right, height: rect.height,
        clipped: button.scrollWidth > button.clientWidth || button.scrollHeight > button.clientHeight,
      };
    }));
    const columns = width < 760 ? 2 : 3;
    expect(new Set(boxes.map((box) => box.x)).size).toBe(columns);
    expect(new Set(boxes.map((box) => box.y)).size).toBe(6 / columns);
    for (const box of boxes) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.clipped).toBe(false);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (process.env.DOCKED_WALLET_SCREENSHOTS) {
      mkdirSync(process.env.DOCKED_WALLET_SCREENSHOTS, { recursive: true });
      await page.screenshot({
        path: path.join(process.env.DOCKED_WALLET_SCREENSHOTS, `wallet-500-fixture-${width}.png`),
      });
    }
  });
}

test("the $500 fixture launch awaits native confirmation and receipt verification before adding 50,000 credits", async ({ page }) => {
  const flow = await walletFixture(page, { approvedCount: 6, holdNativeConfirmation: true });
  const offer = page.getByRole("button", { name: `50,000 ${expectedCreditName} $500.00`, exact: true });
  const balance = page.getByRole("region", { name: "Credits balance" });
  await offer.evaluate((button: HTMLButtonElement) => {
    button.click();
    button.click();
  });
  await expect.poll(flow.launches).toBe(1);
  await expect(offer).toBeDisabled();
  await expect(page.getByRole("status").filter({ hasText: "Opening Google Play to confirm" })).toBeVisible();
  expect(flow.calls).not.toContain("receipt");
  await expect(balance).toContainText("375");
  flow.confirm();
  await expect.poll(() => flow.calls.filter((call) => call === "receipt").length).toBe(1);
  await expect(page.getByRole("status").filter({ hasText: /verifying/i })).toBeVisible();
  await expect(balance).not.toContainText("50,375");
  await expect(page.locator("#credit-history")).not.toContainText("+50,000");
  flow.release();
  await expect(balance).toContainText("50,375");
  await expect(page.getByRole("link", { name: `50,375 ${expectedCreditName}. Open wallet and add credits.`, exact: true })).toBeVisible();
  await expect(
    page.locator("#credit-history").getByRole("paragraph").filter({
      hasText: new RegExp(`Google Play credit purchase · \\+50,000 ${expectedCreditName}`),
    }),
  ).toHaveCount(1);
  expect(flow.launches()).toBe(1);
  expect(flow.calls.filter((call) => call === "receipt")).toHaveLength(1);
});

test("a changed checkout account prevents the $500 native launch", async ({ page }) => {
  const flow = await walletFixture(page, { approvedCount: 6 });
  const offer = page.getByRole("button", { name: `50,000 ${expectedCreditName} $500.00`, exact: true });
  await expect(offer).toBeEnabled();
  flow.switchAccount();
  await offer.click();
  await expect(page.getByRole("status").filter({ hasText: "Account or product changed" })).toBeVisible();
  expect(flow.launches()).toBe(0);
  expect(flow.calls).not.toContain("receipt");
  await expect(page.getByRole("region", { name: "Credits balance" })).toContainText("375");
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
