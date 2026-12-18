import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { chromium, expect } from "@playwright/test";
import { australian2027Lineup } from "../src/core/approved-australian-rules";
import { rarities } from "../src/core/card-rarity";
import { nflSeven, salary } from "../src/core/nfl-seven";
import { publishedCardSummary } from "../src/server/published-player-averages";
import { bundleCommunityFixture } from "../tests/fixtures/bundle-community";

async function main() {
  const js = await bundleCommunityFixture(
    "tests/fixtures/season-average-card.tsx",
  );
  const css = [
    ...readFileSync("src/app/layout.tsx", "utf8").matchAll(
      /import "\.\/(.+\.css)"/g,
    ),
  ]
    .map((m) => readFileSync("src/app/" + m[1], "utf8"))
    .join("\n");
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    for (const width of [360, 412]) {
      const page = await browser.newPage({
        viewport: { width, height: 840 },
        reducedMotion: "reduce",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const requests: string[] = [];
      let fail = false;
      await page.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== "http://docked.test") return route.abort();
        if (url.pathname === "/")
          return route.fulfill({
            contentType: "text/html",
            body: '<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/styles.css"><body class="fantasy-mode" style="background:#0b101a;padding:12px"><main id="root"></main><script src="/fixture.js"></script>',
          });
        if (url.pathname === "/styles.css")
          return route.fulfill({ contentType: "text/css", body: css });
        if (url.pathname === "/fixture.js")
          return route.fulfill({ contentType: "text/javascript", body: js });
        if (url.pathname.startsWith("/api/")) {
          requests.push(url.pathname);
          if (url.pathname !== "/api/fantasy/season-summary" || fail)
            return route.fulfill({ status: 503, body: "" });
          return route.fulfill({
            json: {
              season: 2026,
              summary: publishedCardSummary(
                url.searchParams.get("sport")!,
                url.searchParams.get("player")!,
              ),
            },
          });
        }
        const file = resolve("public", "." + url.pathname);
        if (!file.startsWith(resolve("public") + sep)) return route.abort();
        try {
          return await route.fulfill({ path: file });
        } catch {
          return route.abort();
        }
      });
      await page.goto("http://docked.test/");
      const flip = page.locator(".collectible-flip-control");
      const capHit = page.locator(".collectible-cap-hit");
      await expect(flip).toBeVisible();
      assert.equal(requests.length, 0);
      await flip.click();
      const back = page.locator(".season-card-summary");
      await expect(capHit).toContainText("Traditional cap hit");
      await expect(capHit.locator("strong")).toHaveText("$800,000");
      await expect(back).toContainText("2026 through Week 11");
      await expect(back).toContainText("17.81");
      await expect(back).toContainText("7 appearances");
      for (const s of ["246.71", "1.43", "0.86", "22.29"])
        await expect(back).toContainText(s);
      const geometry = await back.evaluate((el) => ({
        content: el.getBoundingClientRect().bottom,
        edition: el
          .closest(".collectible-back")!
          .querySelector(".collectible-edition")!
          .getBoundingClientRect().top,
      }));
      assert(
        geometry.content < geometry.edition,
        "Stats overlap the edition strip",
      );
      if (width === 412 && process.env.DOCKED_SEASON_CARD_PREVIEW)
        await page.locator(".collectible-flip").screenshot({
          path: process.env.DOCKED_SEASON_CARD_PREVIEW,
          animations: "disabled",
        });
      await flip.click();
      await flip.click();
      await expect(back).toContainText("17.81");
      assert.equal(requests.length, 1);
      for (const sport of ["afl", "nrl"]) {
        await page.goto("http://docked.test/?sport=" + sport);
        await flip.click();
        const afl = sport === "afl";
        await expect(back).toContainText("2026 regular season");
        await expect(back).toContainText(afl ? "80.8" : "54.22");
        await expect(back).toContainText(
          afl ? "20 appearances" : "18 appearances",
        );
        await expect(back).toContainText(afl ? "5.1" : "36.28");
        await expect(back).toContainText(
          afl ? "Classic fantasy points" : "Fantasy points per game",
        );
        if (width === 412 && process.env.DOCKED_SEASON_CARD_PREVIEW)
          await page.locator(".collectible-flip").screenshot({
            path: process.env.DOCKED_SEASON_CARD_PREVIEW.replace(
              /\.png$/i,
              "-" + sport + ".png",
            ),
            animations: "disabled",
          });
        await page.goto("http://docked.test/?sport=" + sport + "&missing=1");
        await flip.click();
        await expect(back).toContainText("Season averages unavailable");
        await expect(capHit).toContainText("$800,000");
      }
      for (const sport of ["afl", "nrl", "nfl"] as const) {
        const lineup = sport === "nfl" ? nflSeven : australian2027Lineup(sport);
        for (const tier of rarities) {
          await page.goto(`http://docked.test/?sport=${sport}&tier=${tier}`);
          await flip.click();
          await expect(capHit.locator("strong")).toHaveText(
            "$" + salary(tier, lineup).toLocaleString("en-AU"),
          );
          await expect(back.locator("dd")).toHaveCount(6);
          const gap = await back.evaluate((el) =>
            el.closest(".collectible-flip")!
              .querySelector(".collectible-flip-control")!
              .getBoundingClientRect().top - el.getBoundingClientRect().bottom,
          );
          assert(gap >= 0, `Stats overlap flip control for ${sport} ${tier}`);
        }
      }
      fail = true;
      await page.goto("http://docked.test/");
      await flip.click();
      await expect(page.getByRole("alert")).toBeVisible();
      await expect(capHit).toContainText("$800,000");
      fail = false;
      await page.getByRole("button", { name: "Retry", exact: true }).click();
      await expect(back).toContainText("246.71");
      assert(requests.every((r) => r === "/api/fantasy/season-summary"));
      assert.deepEqual(errors, []);
      await page.close();
      console.log(
        "PASS",
        width,
        "card flip, verified NFL/AFL/NRL values, safe-area layout, unavailable AFL/NRL, cached re-flip and retry",
      );
    }
  } finally {
    await browser.close();
  }
}
void main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
