import { expect, test } from "@playwright/test";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

test("My Cards combines position and team, distinguishes copies and drops stale ownership", async ({ page }) => {
  const js = await bundleCommunityFixture("tests/fixtures/member-card-grid.tsx");
  const member = "local-owner";
  const entries = Array.from({ length: 27 }, (_, index) => ({
    id: "copy-" + index,
    name: "Example Player",
    tier: "RARE",
    player_id: "fixture-player-" + index % 3,
    serial: index + 1,
    max_supply: 5000,
    sport: "afl",
    team: index % 3 ? "Sydney" : "Adelaide",
    position: index % 3 ? "FWD" : "MID",
    eligible_positions: index % 3 === 2 ? ["MID", "FWD"] : index % 3 ? ["FWD"] : ["MID"],
    inventory: "collectible",
    averageScore: index + 55,
  }));
  let mismatch = false;
  await page.addInitScript(() => localStorage.setItem("docked:active-sport", "afl"));
  await page.route("**/*", async route => {
    const { pathname, searchParams: q } = new URL(route.request().url());
    if (pathname === "/fantasy/cards") {
      return route.fulfill({contentType: "text/html", body:
        `<main id="fixture-root"></main><script>${js.replaceAll("</script","<\\/script")}</script>`});
    }
    if (pathname !== "/api/fantasy/collection")
      return route.fulfill({ json: {} });
    const list = entries.filter(c =>
      (!q.get("team") || q.get("team") === c.team) &&
      c.eligible_positions.some(p => !q.get("position") || q.get("position") === p) &&
      String(c.serial).includes(q.get("search") || "")
    );
    const start = Number(q.get("cursor")) || 0;
    return route.fulfill({ json: {
      member: mismatch ? "different-member" : member, sport: "afl",
      total: entries.length, filtered: list.length, counts: { RARE: entries.length },
      cards: list.slice(start, start + 18), next: list.length > start + 18 ? String(start+18) : null,
      teams: ["Adelaide", "Sydney"], positions: ["MID", "FWD"], supportsAverages: true, revision: "fixture",
    } });
  });
  await page.goto("https://fixture.invalid/fantasy/cards?sport=afl");
  const next = page.getByRole("button", { name: "Next cards" });
  await expect(next).toBeEnabled();
  await page.locator(".card-browser button").first().click();
  const filters = page.locator(".owned-filter-fields select");
  await filters.nth(0).selectOption("MID");
  await expect(page.locator(".owned-refinements")).toContainText("18 matches");
  await filters.nth(1).selectOption("Sydney");
  await expect(page.locator(".owned-refinements")).toContainText("9 matches");
  await page.getByText("Show cards", { exact: true }).click();
  await expect(page.locator(".owned-tile")).toHaveCount(9);
  await expect(page.getByRole("button", { name: /MID\/FWD.*Rare.*#003/ })).toHaveCount(1);
  await page.getByRole("button", { name: "List view" }).click();
  await expect(page.locator(".owned-row")).toHaveCount(9);
  await page.locator(".card-browser input").fill("#003");
  await expect(page.locator(".owned-row")).toHaveCount(1);
  await page.locator(".owned-reset").click();
  await expect(page.locator(".owned-row")).toHaveCount(18);
  await next.click();
  await expect(page.locator(".owned-row")).toHaveCount(9);
  mismatch = true;
  await page.evaluate(() => window.dispatchEvent(new Event("docked-market-changed")));
  await expect(page.locator(".owned-error")).toContainText("Your account changed");
  await expect(page.locator(".owned-row")).toHaveCount(0);
});
