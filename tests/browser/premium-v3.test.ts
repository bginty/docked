import { test, expect, type Locator } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import { packFixture, packMember, packNow } from "../fixtures/pack-economy";
import { executeCredits } from "../../src/core/credits-sandbox";
import {
  memberTestCommand,
  memberTestView,
  testReceipt,
} from "../../src/core/member-test-wallet";

const premium = "premium-nine-seven-test-v3";
const guarantee =
  "Every card is guaranteed Ultra Rare or better. Legendary and Icon cards are not guaranteed.";
const premiumOdds = [
  ["Ultra Rare", "90%"],
  ["Legendary", "9.9%"],
  ["Icon", "0.1%"],
];
const standardOdds = [
  ["Rare", "85%"],
  ["Elite", "12%"],
  ["Ultra Rare", "2.5%"],
  ["Legendary", "0.49%"],
  ["Icon", "0.01%"],
];
let script: string, css: string, base: string, server: Server;

test.beforeAll(async () => {
  script = await bundleCommunityFixture("tests/fixtures/pack-shopping.tsx");
  const layout = await readFile("src/app/layout.tsx", "utf8");
  const styles = [
    ...Array.from(
      layout.matchAll(/import "\.\/(.+?\.css)";/g),
      ([, file]) => "src/app/" + file,
    ),
    "src/app/test-wallet.css",
    "src/components/member-pack-shop.css",
  ];
  css = (await Promise.all(styles.map((path) => readFile(path, "utf8")))).join(
    "\n",
  );
});

test.beforeEach(async ({ page }) => {
  // The shared visual server's default catalogue is Premium v2. Use the
  // dedicated v3 fixture and a fresh HTTP wallet for every purchase test.
  let state = packFixture();
  server = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    if (
      req.headers.host !== new URL(base).host ||
      new URL(req.url!, base).pathname !== "/api/test-wallet" ||
      !["GET", "POST"].includes(req.method!)
    ) {
      res.writeHead(404).end();
      return;
    }
    try {
      let result: unknown = null;
      if (req.method === "POST") {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const input = JSON.parse(Buffer.concat(chunks).toString());
        const command = memberTestCommand(input.command);
        if (command.kind !== "buy-pack" && command.kind !== "open-pack")
          throw Error("Only synthetic pack operations are enabled");
        const out = executeCredits(
          state,
          packMember,
          input.request,
          command,
          packNow,
        );
        state = out.state;
        result =
          command.kind === "open-pack"
            ? testReceipt(state, command.entitlement, packMember.id)
            : out.result;
      }
      res.end(
        JSON.stringify({
          state: memberTestView(state, packMember.id, [], false, packNow),
          result,
        }),
      );
    } catch (error) {
      res
        .writeHead(400)
        .end(JSON.stringify({ outcome: "rejected", error: String(error) }));
    }
  });
  await new Promise<void>((done, reject) => {
    server.once("error", reject).listen(0, "127.0.0.1", done);
  });
  const address = server.address();
  if (!address || typeof address === "string")
    throw Error("Local wallet unavailable");
  base = `http://127.0.0.1:${address.port}`;
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    if (url.pathname === "/api/test-wallet") return route.continue();
    if (route.request().method() !== "GET") return route.abort();
    if (url.pathname === "/api/weekly-core")
      return route.fulfill({
        json: {
          state: {
            enabled: false,
            serverTime: packNow,
            packs: [],
            sport: "nfl",
          },
        },
      });
    if (url.pathname === "/fixture.css")
      return route.fulfill({ contentType: "text/css", body: css });
    if (url.pathname === "/fixture.js")
      return route.fulfill({ contentType: "text/javascript", body: script });
    if (/^\/(brand|images)\/[\w./-]+\.(svg|webp|png|jpe?g)$/.test(url.pathname))
      return route.fulfill({ path: "public" + url.pathname });
    if (url.pathname !== "/fantasy/test-wallet") return route.abort();
    return route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><body class="fantasy-mode"><main id="fixture-root"></main><script src="/fixture.js"></script></body></html>',
    });
  });
});

test.afterEach(async () => {
  await new Promise<void>((done, reject) =>
    server.close((error) => (error ? reject(error) : done())),
  );
});

async function checkOdds(panel: Locator, expected: string[][]) {
  const table = panel.getByRole("table", {
    name: "Per card · before supply checks",
    exact: true,
  });
  await expect(table.getByRole("row")).toHaveCount(expected.length + 1);
  for (const [rarity, percent] of expected) {
    const row = table
      .getByRole("row")
      .filter({
        has: panel.page().getByRole("cell", { name: rarity, exact: true }),
      });
    await expect(row.getByRole("cell")).toHaveText([rarity, percent]);
    await expect(row).toBeVisible();
  }
}

for (const width of [412, 1440])
  test(`Premium authoritative panel and Standard disclosure at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 915 });
    const catalogue = page.waitForResponse(base + "/api/test-wallet");
    await page.goto(base + "/fantasy/test-wallet?view=packs#packs");
    const { state } = await (await catalogue).json();
    expect(state.products).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: premium,
          version: premium,
          price: 1800,
          cards: 9,
          odds: expect.objectContaining({
            headline: "9 cards · Ultra Rare or better on every card",
            guarantee,
          }),
        }),
      ]),
    );
    const panel = page.locator('#packs .pack-family[data-family="PREMIUM"]');
    await expect(
      panel.getByRole("heading", { name: "Premium 9 Pack", exact: true }),
    ).toBeVisible();
    await expect(panel.locator("header p")).toHaveText(
      "Ultra Rare, Legendary or Icon on every card.",
    );
    await expect(panel.locator(".pack-product-guarantee")).toHaveText(
      "9 cards",
    );
    await expect(panel.locator(".pack-price")).toHaveText("1,800 test credits");
    await panel.getByText("Rarity Chances", { exact: true }).click();
    await checkOdds(panel, premiumOdds);
    await expect(
      panel.getByText("Core, Rare, Elite: not included.", { exact: true }),
    ).toBeVisible();
    await panel.screenshot({
      path: testInfo.outputPath(`premium-${width}.png`),
    });
    await panel.getByText("Pack Details", { exact: true }).click();
    await expect(panel.getByText(guarantee, { exact: true })).toBeVisible();
    await expect(panel).not.toContainText("No guaranteed rarity");
    await expect(
      panel.getByText(
        /Completed-pack frequencies may differ near exhaustion\./,
      ),
    ).toBeVisible();
    const terms = panel.locator("details").filter({ hasText: guarantee });
    await terms.scrollIntoViewIfNeeded();
    await terms.screenshot({
      path: testInfo.outputPath(`premium-terms-${width}.png`),
    });
    const standard = page.locator(
      '#packs .pack-family[data-family="STANDARD"]',
    );
    await expect(
      standard.getByRole("heading", { name: "Standard 9 Pack", exact: true }),
    ).toBeVisible();
    await expect(standard.locator(".pack-price")).toHaveText(
      "900 test credits",
    );
    await standard.getByText("Rarity Chances", { exact: true }).click();
    await checkOdds(standard, standardOdds);
    await standard.getByText("Pack Details", { exact: true }).click();
    await expect(
      standard.getByText("No guaranteed rarity.", { exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
test("local HTTP purchase uses the reviewed catalogue version, explicit consent, and persisted nine-card results", async ({
  page,
}) => {
  const walletURL = base + "/api/test-wallet";
  const endpoint = walletURL + "?view=packs&result=receipt";
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") writes.push(request.url());
  });
  const catalogue = page.waitForResponse(walletURL);
  await page.goto(base + "/fantasy/test-wallet?view=packs#packs");
  const { state } = await (await catalogue).json();
  const product = state.products.find(
    (p: { tier: string }) => p.tier === "PREMIUM",
  );
  expect(product).toMatchObject({
    id: premium,
    version: premium,
    cards: 9,
    price: 1800,
  });
  expect(state.wallet.spendable).toBe(25000);
  const buy = page.getByRole("button", {
    name: "Buy Premium 9 Pack",
    exact: true,
  });
  await buy.click();
  const review = page.getByRole("dialog", {
    name: "Confirm purchase",
    exact: true,
  });
  await expect(review).toBeVisible();
  await review.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(review).toHaveCount(0);
  await buy.click();
  await expect(
    review.getByRole("heading", { name: "Premium 9 Pack", exact: true }),
  ).toBeVisible();
  await expect(
    review.locator("p.small-note").filter({ hasText: guarantee }),
  ).toBeVisible();
  await expect(review.getByRole("term")).toHaveText([
    "Pack price",
    "You pay",
    "Available",
    "After purchase",
  ]);
  await expect(review.getByRole("definition")).toHaveText([
    "1,800 test credits",
    "1,800 test credits",
    "25,000 test credits",
    "23,200 test credits",
  ]);
  await checkOdds(review, premiumOdds);
  await expect(review).toContainText(
    "No credits deducted until you confirm. Test credits have no cash value.",
  );
  expect(writes).toEqual([]);
  const response = (kind: string) =>
    page.waitForResponse(
      (r) =>
        r.url() === endpoint &&
        r.request().method() === "POST" &&
        r.request().postDataJSON().command.kind === kind,
    );
  const purchase = response("buy-pack");
  const opening = response("open-pack");
  await review
    .getByRole("button", { name: "Confirm Purchase", exact: true })
    .click();
  const res = await purchase;
  expect(res.ok()).toBe(true);
  const sent = res.request().postDataJSON();
  expect(sent.request).toBeTruthy();
  expect(sent.command).toEqual({
    kind: "buy-pack",
    product: product.id,
    configuration: product.version,
    expectedPrice: 1800,
    confirmed: true,
    policy: state.policy,
  });
  const body = await res.json();
  const packId = body.result.entitlement;
  const wallet = body.state.wallet;
  expect(wallet.spendable).toBe(23200);
  expect(body.state.packs).toHaveLength(1);
  expect(body.state.packs[0]).toMatchObject({
    id: packId,
    product: premium,
    configuration: premium,
    paidCredits: 1800,
    status: "SEALED",
  });
  const opened = await opening;
  expect(opened.ok()).toBe(true);
  expect(opened.request().postDataJSON().command).toEqual({
    kind: "open-pack",
    entitlement: packId,
  });
  expect(writes).toEqual([endpoint, endpoint]);
  const first = await opened.json();
  const again = await page.request.post(walletURL, {
    data: sent,
  });
  expect(again.ok()).toBe(true);
  const duplicate = await again.json();
  expect(duplicate.state.wallet).toEqual(wallet);
  expect(duplicate.state.packs).toHaveLength(1);
  expect(duplicate.result.entitlement).toBe(packId);
  const receipt = first.state.packs.find(
    (p: { id: string }) => p.id === packId,
  ).receipt;
  expect(first.result).toEqual(receipt);
  expect(receipt.cards).toHaveLength(9);
  expect(new Set(receipt.cards.map((c: { id: string }) => c.id)).size).toBe(9);
  expect(
    receipt.cards.every((c: { tier: string }) =>
      ["ULTRA_RARE", "LEGENDARY", "ICON"].includes(c.tier),
    ),
  ).toBe(true);
  const refreshed = page.waitForResponse(walletURL);
  await page.reload();
  const saved = (await (await refreshed).json()).state;
  expect(saved.packs).toHaveLength(1);
  expect(saved.packs[0]).toMatchObject({
    id: packId,
    status: "OPENED",
    configuration: premium,
    receipt,
  });
  const reopened = await page.request.post(walletURL, {
    data: {
      request: "browser-replay-" + packId,
      command: { kind: "open-pack", entitlement: packId },
    },
  });
  expect(reopened.ok()).toBe(true);
  const replay = await reopened.json();
  expect(replay.state.wallet).toEqual(wallet);
  expect(replay.state.packs).toHaveLength(1);
  expect(replay.state.packs[0].id).toBe(packId);
  expect(replay.state.packs[0].receipt).toEqual(receipt);
  expect(replay.result).toEqual(receipt);
});
