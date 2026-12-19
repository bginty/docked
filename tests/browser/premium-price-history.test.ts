import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { commercialPack } from "../../src/core/commercial-billing";
import { packOdds } from "../../src/core/pack-odds";
import { previewPackReceipt } from "../../src/components/pack-opening-preview";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

for (const status of ["SEALED", "OPENED"] as const)
test(`historical Premium nine ${status} keeps its receipt and links to the current 4,900-credit shop`, async ({
  page,
}) => {
  const member = randomUUID();
  const id = randomUUID();
  const product = commercialPack("afl", "PREMIUM", 9);
  const receipt = previewPackReceipt("afl");
  const saved = {
    id,
    name: product.name,
    sport: "afl",
    type: "PREMIUM",
    cardCount: 9,
    paidCredits: 5000,
    status,
    product: "afl:premium-9-nfl-paid-sizes-v4",
  };
  const offer = {
    ...product,
    price: product.priceCredits,
    tier: product.type,
    version: product.configurationHash,
    odds: packOdds(product),
    positions: [],
    eligiblePlayers: 20,
    available: true,
    availabilityReason: null,
  };
  const script = await bundleCommunityFixture(
    "tests/fixtures/commercial-purchase-recovery.tsx",
  );
  await page.addInitScript(
    (id) => Object.assign(window, { fixtureMember: id }),
    member,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  let dailyStatusRequests = 0;
  await page.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/rewards/core") dailyStatusRequests++;
    if (u.pathname === "/api/store/google/commercial") {
      if (route.request().method() === "POST") {
        expect(u.searchParams.get("action")).toBe("open");
        expect(route.request().postDataJSON()).toEqual({
          id,
          expectedMember: member,
        });
        return route.fulfill({ json: { ...receipt, id, name: saved.name } });
      }
      return route.fulfill({
        json: {
          member,
          environment: "commercial",
          economyEnabled: true,
          wallet: { spendable: 4900 },
          products: [offer],
          history: [],
          next: null,
          packs: [saved],
        },
      });
    }
    if (u.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
    if (u.pathname !== "/fantasy/cards")
      return route.fulfill({ status: 404, body: "" });
    return route.fulfill({
      contentType: "text/html",
      body: `<main id="fixture-root"></main><script>${script.replaceAll("</script", "<\\/script")}</script>`,
    });
  });
  const direct = status === "SEALED" ? "mine" : "history";
  await page.goto(`https://fixture.invalid/fantasy/cards?tab=packs&sport=afl&packs=${direct}`);
  await expect(page.locator(direct === "mine" ? ".sealed-pack-tile" : ".pack-history-row")).toHaveCount(1);
  await expect(page.locator(".pack-product")).toHaveCount(0);
  expect(dailyStatusRequests).toBe(0);
  await page.getByRole("button", { name: "Free & paid packs" }).click();
  const current = page.getByRole("button", {
    name: "Review Premium 9-card pack",
    exact: true,
  });
  await expect(current).toBeEnabled();
  await expect.poll(() => dailyStatusRequests).toBe(1);
  await page.goBack();
  await expect(page.locator(direct === "mine" ? ".sealed-pack-tile" : ".pack-history-row")).toHaveCount(1);
  await page.goForward();
  await expect(current).toBeEnabled();
  await current.click();
  await expect(page.getByRole("dialog")).toContainText("4,900");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.locator(".pack-history-row")).toContainText("5,000");
  if (status === "OPENED") {
    await page.getByRole("button", { name: "Replay – same cards", exact: true }).click();
    await expect(page.locator(".pack-kicker")).toContainText("NO NEW AWARDS");
    await page.getByRole("button", { name: "Replay pack", exact: true }).click();
  } else {
    await page.getByRole("button", { name: "My Packs", exact: true }).click();
    const pack = page.locator(".sealed-pack-tile");
    await expect(pack).not.toContainText("5,000");
    await pack.getByRole("button", { name: "Open Premium 9 Pack · Aussie Rules" }).click();
    await page.getByRole("button", { name: "Open pack", exact: true }).click();
  }
  await page.getByRole("button", { name: "Reveal All", exact: true }).click();
  await expect(page.locator(".pack-review-card")).toHaveCount(9);
  await expect(page.locator(".pack-opening h3").first()).toHaveText(
    status === "OPENED" ? "Your original pack result" : "Pack opened",
  );
  await expect(
    page.getByRole("button", { name: "Buy another pack", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Browse packs" }),
  ).toHaveAttribute("href", /sport=afl/);
});
