import { test, expect } from "@playwright/test";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

for (const width of [390, 1280]) {
  test(`wallet distinguishes spending from withdrawals at ${width}px`, async ({ page }) => {
    const script = await bundleCommunityFixture("tests/fixtures/commercial-member.tsx");
    const member = "10000000-0000-4000-8000-000000000001";
    const wallet = { spendable: 900, held: 0, reviewRequired: false };
    await page.setViewportSize({ width, height: 844 });
    await page.route("https://fixture.invalid/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/fantasy/test-wallet") {
        return route.fulfill({ contentType: "text/html", body: '<meta name="viewport" content="width=device-width, initial-scale=1"><div id="fixture-root"></div>' });
      }
      if (url.pathname === "/local-identity") return route.fulfill({ json: { member } });
      if (url.pathname === "/api/workspace-wallet" || url.searchParams.get("view") === "wallet-activity") {
        return route.fulfill({ json: { member, wallet, history: [], environment: "commercial" } });
      }
      if (url.searchParams.get("view") === "packs") {
        return route.fulfill({ json: { member, environment: "commercial", products: [], packs: [], history: [] } });
      }
      return route.fulfill({ status: 404 });
    });
    await page.goto("https://fixture.invalid/fantasy/test-wallet");
    await page.addScriptTag({ content: script });
    await expect(page.locator(".dd-credit-summary")).toContainText("Available to spend");
    await expect(page.locator(".dd-credit-summary")).toContainText("900 credits");
    await expect(page.locator(".dd-credit-summary")).toContainText("Store top-ups are for in-app spending only.");
    await page.getByText("What can I withdraw?").click();
    const withdrawals = page.getByRole("link", { name: "Request a withdrawal" });
    await expect(withdrawals).toBeVisible();
    await expect(withdrawals).toHaveAttribute("href", "/profile/withdrawals");
    await expect(page.locator("body")).not.toContainText(/no cash redemption|cannot be withdrawn|not withdrawable/i);
    await expect(page.getByRole("link", { name: "Help & Support" })).toHaveAttribute("href", "/help");
  });
}
