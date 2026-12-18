import { test, expect } from "@playwright/test";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import { australian2027Lineup } from "../../src/core/approved-australian-rules";

let script: string;
test.beforeAll(async () => {
  script = await bundleCommunityFixture("tests/fixtures/australian-rounds.tsx");
});

for (const sport of ["afl", "nrl"] as const)
  test(
    sport +
      " remembers the round and competition, shows a one-player team and never saves on navigation",
    async ({ page }) => {
      const configuration = australian2027Lineup(sport);
      const slot = configuration.slots[0];
      const max = sport === "afl" ? 24 : 27;
      let writes = 0,
        boardRequests = 0;
      await page.setViewportSize({ width: 360, height: 800 });
      await page.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        if (route.request().method() !== "GET") {
          writes++;
          return route.abort();
        }
        if (url.pathname === "/play" || url.pathname === "/results")
          return route.fulfill({
            contentType: "text/html",
            body: '<div id="root"></div><script src="/main.js"></script>',
          });
        if (url.pathname === "/main.js")
          return route.fulfill({
            contentType: "text/javascript",
            body: script,
          });
        if (url.pathname === "/api/personal-team")
          return route.fulfill({
            json: {
              configuration,
              revision: 1,
              selections: [{ slot: slot.id, card: "one" }],
              cards: [
                {
                  id: "one",
                  player_id: "player",
                  sport,
                  name: "Sample Player",
                  team: "Sample",
                  position: slot.positions[0],
                  status: "active",
                  tier: "CORE",
                  listed: false,
                  serial: 1,
                },
              ],
            },
          });
        if (url.pathname === "/api/public-gameplay") {
          if (!url.searchParams.has("view"))
            return route.fulfill({
              json: { state: { sport, competitions: [] } },
            });
          boardRequests++;
          return route.fulfill({
            json: {
              rounds: [],
              participants: [
                { mode: "CORE_ONLY", mine: true, handle: "fixture", filled: 1 },
                { mode: "OPEN", mine: false, handle: "elsewhere", filled: 4 },
              ],
            },
          });
        }
        return route.abort();
      });
      await page.goto("https://fixture.invalid/play?" + sport);
      await expect(page.locator(".gr-progress")).toContainText(
        "1 / " + configuration.slots.length + " filled",
      );
      const selector = page.getByLabel("Select round");
      await expect(selector.locator("option")).toHaveCount(max);
      await expect(page.getByLabel("Previous round")).toBeDisabled();
      await page.getByLabel("Next round").click();
      await expect(selector).toHaveValue("2");
      await selector.selectOption(String(max));
      await expect(page.getByLabel("Next round")).toBeDisabled();
      await page.getByRole("button", { name: "Core", exact: true }).click();
      await expect(page.locator(".gr-progress")).toContainText("0 / 1");
      await expect(page.getByText(/Position gaps/i)).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Auto Fill", exact: true })).toBeVisible();
      await page.goto("https://fixture.invalid/results?" + sport);
      await expect(selector).toHaveValue(String(max));
      await expect(page.locator(".gr-own")).toContainText("@fixture");
      await expect(page.locator(".gr-table tbody tr")).toHaveCount(1);
      await page.getByRole("button", { name: "Season", exact: true }).click();
      await expect(page.locator(".gr-own")).toContainText("@fixture");
      await page.getByRole("button", { name: "All Star", exact: true }).click();
      await expect(page.locator(".gr-table tbody")).toContainText("@elsewhere");
      await page
        .getByRole("button", { name: "Traditional", exact: true })
        .click();
      await expect(page.getByText(/No teams yet/)).toBeVisible();
      expect(writes).toBe(0);
      expect(boardRequests).toBe(1);
    },
  );
