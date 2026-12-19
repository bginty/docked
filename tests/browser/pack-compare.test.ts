import { expect, test } from "@playwright/test";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import { commercialPack } from "../../src/core/commercial-billing";
import { packOdds } from "../../src/core/pack-odds";
import { randomUUID } from "node:crypto";

test("fresh comparison prefers nine and Premium, Buy opens confirmation without a spend", async ({ page }) => {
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
