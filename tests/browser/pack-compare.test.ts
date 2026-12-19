import { expect, test, type Page } from "@playwright/test";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import { commercialPack } from "../../src/core/commercial-billing";
import { packOdds } from "../../src/core/pack-odds";
import { randomUUID } from "node:crypto";

async function openStore(page: Page) {
  const member = randomUUID();
  const writes: string[] = [];
  const script = await bundleCommunityFixture("tests/fixtures/commercial-purchase-recovery.tsx");
  const products = (["STANDARD", "PREMIUM"] as const).flatMap((tier) =>
    ([1, 3, 9] as const).map((size) => {
      const p = commercialPack("afl", tier, size);
      return { ...p, price: p.priceCredits, tier: p.type, version: p.configurationHash,
        odds: packOdds(p), positions: [], eligiblePlayers: 20, available: true };
    }),
  );
  await page.addInitScript((id) => Object.assign(window, { fixtureMember: id }), member);
  await page.route("**/*", (route) => {
    const r = route.request();
    const url = new URL(r.url());
    if (r.method() !== "GET") {
      writes.push(url.pathname);
      return route.abort();
    }
    if (url.pathname === "/api/store/google/commercial")
      return route.fulfill({ json: { member, environment: "commercial", economyEnabled: true,
        wallet: { spendable: 5000 }, products, history: [], next: null, packs: [] } });
    if (url.pathname !== "/fantasy/cards") return route.fulfill({ json: {} });
    return route.fulfill({ contentType: "text/html",
      body: `<main id="fixture-root"></main><script>${script.replaceAll("</script", "<\\/script")}</script>` });
  });
  await page.goto("https://fixture.invalid/fantasy/cards?tab=packs&sport=afl");
  return writes;
}

test("fresh comparison prefers nine and Premium, Buy opens confirmation without a spend", async ({ page }) => {
  const writes = await openStore(page);
  const group = page.getByRole("group", { name: "Cards in each pack" });
  const families = page.locator(".pack-family");
  for (const [step, count] of [9, 1, 3, 9].entries()) {
    const size = group.getByRole("button", { name: count === 1 ? "1 card" : count + " cards", exact: true });
    if (step > 0) await size.click();
    await expect(size).toHaveAttribute("aria-pressed", "true");
    await expect(families.nth(0)).toHaveAttribute("data-family", "PREMIUM");
    await expect(families.nth(1)).toHaveAttribute("data-family", "STANDARD");
    for (const tier of ["Premium", "Standard"]) {
      await expect(page.getByRole("button", {name: "Buy " + tier + " " + count + "-card pack", exact: true})).toHaveText("Buy");
    }
  }
  await page.getByRole("button", {name: "Buy Premium 9-card pack"}).click();
  await expect(page.getByRole("dialog", {name: "Confirm purchase"})).toBeVisible();
  expect(writes).toEqual([]);
});

test.describe("pack purchase confirmation", () => {
  test.use({ hasTouch: true });
  test("a repeated Buy tap keeps review open until deliberate dismissal", async ({ page }) => {
    const writes = await openStore(page);
    // Model a wide screen where the opening control falls outside the sheet.
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.addStyleTag({ content: `
      button[aria-label="Buy Premium 9-card pack"] {
        position: fixed; left: 50px; top: 60px; width: 160px; height: 48px;
      }
      dialog.pack-purchase-sheet[open] { position: fixed; left: 450px; width: 400px; }
    ` });
    const buy = page.getByRole("button", { name: "Buy Premium 9-card pack", exact: true });
    const review = page.getByRole("dialog", { name: "Confirm purchase", exact: true });
    await buy.dblclick();
    await expect(review).toBeVisible();
    expect(await review.evaluate(d => document.elementFromPoint(130, 84) === d)).toBe(true);
    await page.mouse.click(48, 460);
    await expect(review).toHaveCount(0);
    await buy.click();
    await expect(review).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(review).toHaveCount(0);
    await buy.click();
    await review.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(review).toHaveCount(0);
    expect(writes).toEqual([]);
  });

  for (const input of ["touch", "keyboard", "assistive activation"] as const) {
    test(`rapid repeats on Buy require a separate confirmation by ${input}`, async ({ page }) => {
      const writes = await openStore(page);
      // Model a viewport where Buy and Spend coincide, independently of fonts
      // and screen dimensions. Both buttons retain their real event handlers.
      await page.addStyleTag({ content: `
        button[aria-label="Buy Standard 9-card pack"],
        .pack-review-actions button.primary {
          position: fixed; left: 100px; top: 120px; width: 240px; height: 48px;
        }
      ` });
      const buy = page.getByRole("button", { name: "Buy Standard 9-card pack", exact: true });
      const spend = page.getByRole("button", { name: "Spend 700 credits", exact: true });
      await expect(buy).toBeVisible();
      const bounds = await buy.boundingBox();
      if (input === "touch") {
        await page.touchscreen.tap(220, 144);
        await page.touchscreen.tap(223, 145);
      } else if (input === "keyboard") {
        // Two independent clicks need not carry a browser double-click count.
        await page.mouse.click(220, 144);
        await page.mouse.click(220, 144);
      } else {
        await buy.dblclick();
      }
      await expect(spend).toBeEnabled();
      expect(await spend.boundingBox()).toEqual(bounds);
      expect(writes).toEqual([]);
      if (input === "touch") await page.touchscreen.tap(130, 144);
      else if (input === "keyboard") await spend.press("Enter");
      else await spend.evaluate((b: HTMLButtonElement) => b.click());
      await expect.poll(() => writes).toEqual(["/api/store/google/commercial"]);
    });
  }
});
