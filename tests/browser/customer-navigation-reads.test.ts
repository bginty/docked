import { expect, test, type Page } from "@playwright/test";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import { marketActors, marketLabels, marketplaceFixture } from "../fixtures/marketplace-state";
import { marketQuery, marketplaceView } from "../../src/core/marketplace";

let bundle: string;
test.beforeAll(async () => { bundle = await bundleCommunityFixture("tests/fixtures/customer-navigation-reads.tsx"); });
async function mount(page: Page, query = "", script = bundle) {
  await page.route("**/fixture*", route => route.fulfill({
    contentType: "text/html", body: '<main id="fixture-root"></main>',
  }));
  await page.goto("https://docked.test/fixture" + query);
  await page.addScriptTag({ content: script });
}

test("opening an alert loads Deals directly and pauses listing polls until the chat closes", async ({ page }) => {
  const market = await bundleCommunityFixture("tests/fixtures/marketplace-refresh.tsx");
  const member = marketActors[0].id;
  const room = "11111111-1111-4111-8111-111111111111";
  const state = marketplaceFixture();
  const tabs: string[] = [];
  let conversationReads = 0;
  await page.clock.install();
  await page.route("**/api/marketplace?*", route => {
    const params = new URL(route.request().url()).searchParams;
    const query = marketQuery.parse(Object.fromEntries(params));
    tabs.push(query.tab);
    const view = marketplaceView(state, member, marketLabels, query,
      { reserved: [], rounds: [], tradingEnabled: true, offersEnabled: true }, Date.now());
    return route.fulfill({ json: { state: { ...view, conversationsEnabled: true } } });
  });
  await page.route("**/api/marketplace/conversations*", route => {
    conversationReads++;
    return route.fulfill({ json: { member, result: { rooms: [], messages: [], more: false } } });
  });
  await page.route("**/api/locker-room/push*", route => route.fulfill({ json: { available: false } }));
  await mount(page, "?offerRoom=" + room, market);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect.poll(() => conversationReads).toBe(1);
  expect(tabs).toEqual(["swaps"]);
  await page.clock.fastForward(25_000);
  await expect.poll(() => conversationReads).toBeGreaterThan(1);
  expect(tabs).toEqual(["swaps"]);
  await dialog.getByRole("button", { name: "Close panel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => tabs.length).toBe(2);
});

test("profile focus events share a read and Retry recovers from a refused summary", async ({ page }) => {
  const profile = await bundleCommunityFixture("tests/fixtures/member-collection-update.tsx");
  let reads = 0, deny = false;
  let release: (() => void) | undefined;
  await page.route("**/api/sports-beta*", route => route.fulfill({ json: { allowed: ["afl", "nrl"] } }));
  await page.route("**/api/profile/collection-record*", async route => {
    reads++;
    if (reads === 1) await new Promise<void>(resolve => { release = resolve; });
    const sport = new URL(route.request().url()).searchParams.get("sport");
    return route.fulfill({ status: deny ? 403 : 200, json: { member: "local-member", sport, total: 18, opened: 1, entries: 2,
      counts: { CORE: 18, RARE: 0, ELITE: 0, ULTRA_RARE: 0, LEGENDARY: 0, ICON: 0 } } });
  });
  await mount(page, "?sport=afl", profile);
  await expect.poll(() => !!release).toBe(true);
  await page.evaluate(() => {
    window.dispatchEvent(new Event("focus"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  release!();
  const total = page.locator(".profile-record-stats strong").first();
  await expect(total).toHaveText("18");
  expect(reads).toBe(1);
  deny = true;
  await page.evaluate(() => window.dispatchEvent(new Event("docked-app-resume")));
  await expect(page.getByRole("button", { name: "Retry", exact: true })).toBeVisible();
  await expect(total).toHaveCount(0);
  deny = false;
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(total).toHaveText("18");
  expect(reads).toBe(3);
});

test("tab visits reuse a member balance, financial events supersede pending reads, and account changes clear it", async ({ page }) => {
  let calls = 0, balance = 120, member = "member-a", denied = false;
  let delayNext = false;
  let release: (() => void) | undefined;
  await page.clock.install();
  await page.route("**/api/test-wallet*", async route => {
    calls++;
    const snapshot = { member, wallet: { spendable: balance }, packs: [] };
    if (delayNext) {
      delayNext = false;
      await new Promise<void>(resolve => { release = resolve; });
    }
    await route.fulfill({ status: denied ? 403 : 200, json: { state: snapshot } });
  });
  await mount(page);
  const shown = page.locator("output");
  await expect(shown).toHaveText("120");
  for (const tab of ["cards", "market", "profile"]) await page.getByRole("button", { name: tab }).click();
  expect(calls).toBe(1);
  await page.clock.fastForward(16_000);
  balance = 125;
  await page.getByRole("button", { name: "play", exact: true }).click();
  await expect(shown).toHaveText("125");
  expect(calls).toBe(2);

  const invalidate = () => page.evaluate(() => window.dispatchEvent(new Event("docked-app-resume")));
  delayNext = true;
  await invalidate();
  await expect.poll(() => !!release).toBe(true);
  balance = 170;
  await invalidate();
  release!();
  await expect(shown).toHaveText("170");
  expect(calls).toBe(4);

  delayNext = true;
  release = undefined;
  member = "member-b";
  balance = 35;
  await page.getByRole("button", { name: "Switch account" }).click();
  await expect.poll(() => !!release).toBe(true);
  await expect(shown).toHaveText("unavailable");
  release!();
  await expect(shown).toHaveText("35");
  // The server can switch accounts independently of the already mounted layout.
  member = "member-a";
  await invalidate();
  await expect(shown).toHaveText("unavailable");
  member = "member-b";
  await page.getByRole("button", { name: "cards", exact: true }).click();
  await expect(shown).toHaveText("35");
  denied = true;
  await invalidate();
  await expect(shown).toHaveText("unavailable");
});

test("both trade switches share availability but verify their own subscription, and recheck after foreground", async ({ page }) => {
  const statusTopics: string[] = [];
  let capabilities = 0;
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "serviceWorker", { value: {
      getRegistration: async () => ({ pushManager: { getSubscription: async () => ({ endpoint: "https://push.invalid/test" }) } }),
    } });
    Object.defineProperty(window, "Notification", { value: { permission: "granted" } });
    Object.defineProperty(window, "PushManager", { value: class {} });
  });
  await page.route("**/api/locker-room/push*", async route => {
    const req = route.request();
    if (req.method() === "GET") {
      capabilities++;
      return route.fulfill({ json: { available: true, publicKey: "test" } });
    }
    expect(req.postDataJSON().action).toBe("status");
    const topic = new URL(req.url()).searchParams.get("topic")!;
    statusTopics.push(topic);
    return route.fulfill({ json: { enabled: topic === "market-chat" } });
  });
  await mount(page, "?alerts");
  await expect(page.getByRole("switch", { name: /Message alerts/ })).toBeChecked();
  await expect(page.getByRole("switch", { name: /Offer alerts/ })).not.toBeChecked();
  expect(capabilities).toBe(1);
  expect(statusTopics.sort()).toEqual(["market-chat", "market-offer"]);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(() => statusTopics.length).toBe(4);
  expect(capabilities).toBe(2);
});
