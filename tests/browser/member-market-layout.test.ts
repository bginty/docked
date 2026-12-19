import { expect, test } from "@playwright/test";
import { marketQuery, marketplaceView } from "../../src/core/marketplace";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import { marketActors, marketLabels, marketplaceFixture } from "../fixtures/marketplace-state";

for (const width of [390, 1440]) {
  test(`Market starts in list and retains the chosen layout at ${width}px`, async ({ page }) => {
    const js = await bundleCommunityFixture("tests/fixtures/marketplace-refresh.tsx");
    const state = marketplaceFixture();
    await page.setViewportSize({ width, height: 844 });
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.pathname === "/fantasy/market") {
        return route.fulfill({
          contentType: "text/html",
          body: `<main id="fixture-root"></main><script>${js.replaceAll("</script", "<\\/script")}</script>`,
        });
      }
      if (url.pathname !== "/api/marketplace") return route.fulfill({ json: {} });
      const query = marketQuery.parse(Object.fromEntries(url.searchParams));
      const view = marketplaceView(state, marketActors[0].id, marketLabels, query,
        { reserved: [], rounds: [], tradingEnabled: true, offersEnabled: true }, Date.now());
      return route.fulfill({ json: { state: view } });
    });
    await page.goto("https://fixture.invalid/fantasy/market?sport=nfl");
    const control = (name: string) => page.getByRole("button", { name: name + " view", exact: true });
    const results = page.locator(".market-results");
    await expect(results).toHaveAttribute("data-layout", "list");
    for (const name of ["Grid", "List"]) {
      await control(name).click();
      await expect(results).toHaveAttribute("data-layout", name.toLowerCase());
      await page.reload();
      await expect(control(name)).toHaveAttribute("aria-pressed", "true");
      await expect(results).toHaveAttribute("data-layout", name.toLowerCase());
    }
  });
}
