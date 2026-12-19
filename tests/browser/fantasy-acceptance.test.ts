import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
const out =
  process.env.FANTASY_ACCEPTANCE_ARTIFACT_DIR ??
  "docs/qa/fantasy-ux/regression";
let bundle = "";
test.beforeAll(async () => {
  await mkdir(out, { recursive: true });
  bundle = await bundleCommunityFixture(
    "tests/fixtures/fantasy-acceptance.tsx",
  );
});
for (const width of [360, 412, 1440])
  test(`fantasy journey layout, navigation and honest states at ${width}px`, async ({
    page,
  }) => {
    test.setTimeout(180000);
    await page.setViewportSize({ width, height: 915 });
    const errors: string[] = [];
    const saves: {
      action: string;
      request_id: string;
      payload: { cards: string[] };
    }[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "https://fantasy.example.invalid")
        return route.abort();
      if (
        url.pathname === "/api/sports-beta" &&
        route.request().method() === "GET"
      )
        return route.fulfill({ json: { allowed: ["afl"] } });
      if (
        url.pathname === "/api/fantasy" &&
        route.request().method() === "POST"
      )
        saves.push(route.request().postDataJSON());
      if (url.pathname.startsWith("/api/"))
        return route.fulfill({
          status: 503,
          json: {
            error: "Authored outage. No transaction was submitted.",
            outcome: "unconfirmed",
          },
        });
      if (url.pathname === "/fixture")
        return route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html lang="en"><head><title>Fantasy design fixture</title></head><body class="fantasy-mode"><div id="fixture-root"></div></body></html>',
        });
      const root = path.resolve("public"),
        file = path.resolve(root, "." + url.pathname);
      if (!file.startsWith(root + path.sep)) return route.abort();
      try {
        return route.fulfill({
          body: await readFile(file),
          contentType: file.endsWith(".webp")
            ? "image/webp"
            : file.endsWith(".png")
              ? "image/png"
              : "font/woff2",
        });
      } catch {
        return route.abort();
      }
    });
    await page.goto("https://fantasy.example.invalid/fixture");
    const layout = await readFile("src/app/layout.tsx", "utf8");
    const styles = await Promise.all(
      [...layout.matchAll(/import "\.\/([^"\n]+\.css)"/g)].map(([, file]) =>
        readFile("src/app/" + file, "utf8"),
      ),
    );
    await page.addStyleTag({ content: styles.join("\n") });
    await page.addScriptTag({ content: bundle });
    async function checkLayout() {
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
      if (width === 412) {
        const a = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze();
        expect(
          a.violations.map((v) => ({
            id: v.id,
            nodes: v.nodes.map((n) => n.target),
          })),
        ).toEqual([]);
      }
    }
    for (const [tab, name] of [
      ["play", "Your club."],
      ["cards", "My collection"],
      ["market", "Find your next first-team player."],
      ["social", "Community"],
      ["profile", "Fixture member"],
    ]) {
      await page.evaluate((t) => Reflect.get(window, "renderFantasy")(t), tab);
      await expect(
        page.getByRole("heading", { level: 1, name, exact: true }),
      ).toBeVisible();
      const nav = page.getByRole("navigation", {
        name: width < 768 ? "Mobile app navigation" : "App navigation",
        exact: true,
      });
      await expect(
        nav.getByRole("link", {
          name: {
            play: "Play",
            cards: "Cards",
            market: "Market",
            social: "Social",
            profile: "Profile",
          }[tab],
          exact: true,
        }),
      ).toHaveAttribute("aria-current", "page");
      await checkLayout();
      await page.screenshot({
        path: `${out}/${tab}-${width}.png`,
        fullPage: true,
      });
    }
    const legacy = (tab: string) =>
      page.evaluate(
        (t) => Reflect.get(window, "renderFantasy")(t, false, true),
        tab,
      );
    await page.evaluate(() =>
      history.replaceState(null, "", "?sport=football"),
    );
    await legacy("cards");
    await expect(
      page.getByText("11 cards · FOOTBALL", { exact: true }),
    ).toBeVisible();
    await checkLayout();
    await page
      .getByRole("button", {
        name: "View Fictional Alexander Northbridge-Wellington card details",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("dialog", {
        name: "Fictional Alexander Northbridge-Wellington",
      }),
    ).toBeVisible();
    await page.screenshot({
      path: `${out}/card-detail-${width}.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "Close panel" }).click();
    await legacy("play");
    await expect(page.locator(".field-player.empty-slot")).toHaveCount(11);
    await checkLayout();
    for (let i = 0; i < 11; i++) {
      await page.locator(".empty-slot").first().click();
      await page.locator(".player-picker button").first().click();
    }
    await page.getByRole("button", { name: "Save Team", exact: true }).click();
    // The background refresh alert can report the same simulated outage.
    // Only the save status promises a retry with the original request.
    await expect(
      page.getByRole("status").and(
        page.getByText(
          "Authored outage. No transaction was submitted. Retry the pending action below to confirm its outcome without duplicating it.",
          { exact: true },
        ),
      ),
    ).toBeVisible();
    const retry = page.getByRole("button", {
      name: "Retry pending action",
      exact: true,
    });
    await expect(retry).toBeVisible();
    await page.screenshot({
      path: `${out}/team-error-${width}.png`,
      fullPage: true,
    });
    // UI response fixture only; SQL persistence is verified independently.
    expect(saves).toHaveLength(1);
    expect(saves[0].action).toBe("save_lineup");
    expect(saves[0].payload.cards).toHaveLength(11);
    expect(new Set(saves[0].payload.cards).size).toBe(11);
    expect(saves[0].request_id).toBeTruthy();
    await page.route(
      "https://fantasy.example.invalid/api/fantasy",
      async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        const request = route.request().postDataJSON();
        saves.push(request);
        const state = await page.evaluate((p) => {
          const s = Reflect.get(window, "fantasyFixtureState");
          s.entries = [{ competition_id: p.competition_id, cards: p.cards }];
          return s;
        }, request.payload);
        await route.fulfill({ json: { state, result: {} } });
      },
    );
    await retry.click();
    await expect(
      page.getByText("Team confirmed on the server. Competition entry saved."),
    ).toBeVisible();
    expect(saves).toHaveLength(2);
    expect(saves[1]).toEqual(saves[0]);
    await legacy("cards");
    await expect(
      page.getByText("11 cards · FOOTBALL", { exact: true }),
    ).toBeVisible();
    await legacy("play");
    await expect(page.locator(".field-player:not(.empty-slot)")).toHaveCount(
      11,
    );
    await page.getByRole("button", { name: "List view", exact: true }).click();
    await expect(page.locator(".field-list")).toBeVisible();
    const sport = page.getByRole("navigation", { name: "Sport", exact: true });
    const afl = sport.getByRole("button", {
      name: "Aussie Rules",
      exact: true,
    });
    await afl.click();
    await expect(
      page.getByRole("heading", { name: "Aussie Rules unavailable" }),
    ).toBeVisible();
    await legacy("cards");
    await expect(
      page.getByText("0 cards · Aussie Rules", { exact: true }),
    ).toBeVisible();
    await legacy("play");
    await expect(
      page.getByRole("heading", { name: "Aussie Rules unavailable" }),
    ).toBeVisible();
    await expect(afl).toHaveAttribute("aria-pressed", "true");
    await sport
      .getByRole("button", { name: "American Football", exact: true })
      .click();
    await page.evaluate(() =>
      Reflect.get(window, "renderFantasy")("cards", true),
    );
    await expect(
      page.getByRole("heading", {
        name: "My collection",
        level: 1,
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByText("0 matching cards", { exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: `${out}/collection-empty-${width}.png`,
      fullPage: true,
    });
    expect(errors).toEqual([]);
  });
