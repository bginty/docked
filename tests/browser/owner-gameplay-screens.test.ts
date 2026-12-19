import { test, expect } from "@playwright/test";
import { dynastyDeckBrand } from "../../src/brand/customer-brand";
import { customerAppearance } from "../../src/core/customer-appearance";
import {
  sandboxTradeFees,
  tradeFeeWindow,
} from "../../src/core/fantasy-market-fees";
import AxeBuilder from "@axe-core/playwright";
import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { existsSync } from "node:fs";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
const out = "docs/qa/fantasy-ux/screens";
test.skip(
  !existsSync("private-data/owner-gameplay/hosted-state.json"),
  "Requires the isolated hosted QA backend snapshot; never substitutes fabricated values",
);
for (const width of [412, 1440])
  test(`owner QA backend data rendered through all five tabs ${width}`, async ({
    page,
  }) => {
    test.setTimeout(180000);
    await mkdir(out, { recursive: true });
    const state = JSON.parse(
      await readFile("private-data/owner-gameplay/hosted-state.json", "utf8"),
    );
    const bundle = await bundleCommunityFixture(
      "tests/fixtures/fantasy-acceptance.tsx",
    );
    await page.setViewportSize({ width, height: 915 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let fail = false;
    let held: Promise<void> | null = null;
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "https://owner-qa.example.invalid")
        return route.abort();
      if (route.request().method() !== "GET") {
        errors.push("Unexpected mutation in a read-only owner fixture");
        return route.abort();
      }
      if (url.pathname === "/api/sports-beta")
        return route.fulfill({ json: { allowed: [] } });
      if (url.pathname === "/api/fantasy/market-proposal")
        return route.fulfill({
          json: {
            mode: "ILLUSTRATION_ONLY",
            serverTime: new Date().toISOString(),
            policy: sandboxTradeFees,
            window: tradeFeeWindow(sandboxTradeFees, Date.now()),
            executionEnabled: false,
          },
        });
      if (url.pathname === "/api/fantasy") {
        if (held) await held;
        return route.fulfill({
          status: fail ? 503 : 200,
          json: fail ? { outcome: "unconfirmed" } : { state, result: {} },
        });
      }
      if (url.pathname.startsWith("/api/"))
        return route.fulfill({
          status: 503,
          json: { error: "No archived response" },
        });
      if (url.pathname === "/fixture")
        return route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html lang="en" data-scroll-behavior="smooth" data-appearance="${customerAppearance()}"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Owner QA component review</title></head><body class="fantasy-mode"${dynastyDeckBrand ? ' data-brand-preview="dynasty-deck"' : ""}><div id="fixture-root"></div></body></html>`,
        });
      const root = path.resolve("public"),
        file = path.resolve(root, "." + url.pathname);
      if (!file.startsWith(root + path.sep)) return route.abort();
      try {
        return route.fulfill({
          body: await readFile(file),
          contentType: file.endsWith(".svg")
            ? "image/svg+xml"
            : file.endsWith(".webp")
              ? "image/webp"
              : file.endsWith(".png")
                ? "image/png"
                : "font/woff2",
        });
      } catch {
        return route.abort();
      }
    });
    await page.goto("https://owner-qa.example.invalid/fixture");
    await page.evaluate((s) => Reflect.set(window, "ownerQaState", s), state);
    const layout = await readFile("src/app/layout.tsx", "utf8");
    const styles = await Promise.all(
      [...layout.matchAll(/import "\.\/([^"\n]+\.css)"/g)].map(([, file]) =>
        readFile("src/app/" + file, "utf8"),
      ),
    );
    await page.addStyleTag({ content: styles.join("\n") });
    await page.addScriptTag({ content: bundle });
    const profileName: string =
      state.team_name ||
      state.members.find(
        (member: { id: string }) => member.id === state.user_id,
      )?.name;
    expect(profileName).toBeTruthy();
    for (const [tab, name] of [
      ["play", "Your club."],
      ["cards", "My collection"],
      ["market", "Find your next first-team player."],
      ["social", "Community"],
      ["profile", profileName],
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
          name: tab[0].toUpperCase() + tab.slice(1),
          exact: true,
        }),
      ).toHaveAttribute("aria-current", "page");
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
      expect(
        (
          await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
            .analyze()
        ).violations.map(({ id, nodes }) => ({
          id,
          nodes: nodes.map(({ target, failureSummary }) => ({
            target,
            failureSummary,
          })),
        })),
      ).toEqual([]);
      await page.screenshot({
        path: `${out}/${tab}-${width}.png`,
        fullPage: true,
      });
    }
    // The October archive is an eleven-player beta season. Use its original
    // sport, server clock and inventory with the retained football components.
    expect(state.release_channel).toBe("beta");
    expect(state.cards).toHaveLength(11);
    expect(
      state.cards.every((card: { sport: string }) => card.sport === "football"),
    ).toBe(true);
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
    await page
      .getByRole("button", { name: /card details/i })
      .first()
      .click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.screenshot({
      path: `${out}/details-${width}.png`,
      fullPage: false,
    });
    await page.getByRole("button", { name: "Close panel" }).click();
    await legacy("play");
    await page
      .getByRole("button", { name: "View Points", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Round points", exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: out + "/points-" + width + ".png",
      fullPage: true,
    });
    const scored = page
      .locator(".fantasy-field .field-player:not(.empty-slot)")
      .first();
    await expect(scored).toBeVisible();
    await scored.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.screenshot({
      path: out + "/points-detail-" + width + ".png",
      fullPage: false,
    });
    await page.getByRole("button", { name: "Close panel" }).click();
    await page.getByRole("button", { name: "Pick Team", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Next editable lineup", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Team selection is always free.", { exact: true }),
    ).toBeVisible();
    // Both an empty slot and an editable player open the current picker directly.
    const empty = page.locator(".empty-slot").first();
    if (await empty.count()) await empty.click();
    else await page.locator(".fantasy-field .field-player").first().click();
    await page.getByLabel("Search player or team").fill("a");
    await page.screenshot({
      path: out + "/field-selection-" + width + ".png",
      fullPage: false,
    });
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // Existing fee illustration only. No live trading or payment capability.
    await legacy("market");
    await page
      .getByRole("button", { name: "Review sandbox trade", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Hosted trading is disabled" }),
    ).toBeDisabled();
    await page.screenshot({
      path: out + "/market-confirmation-" + width + ".png",
      fullPage: false,
    });
    await page.getByRole("button", { name: "Cancel · no fee" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.evaluate(() => Reflect.get(window, "renderFantasy")("profile"));
    await expect(
      page.getByRole("heading", { level: 1, name: profileName, exact: true }),
    ).toBeVisible();

    // Refresh now runs on resume. A failed read exposes the explicit retry.
    const refresh = page.getByRole("button", {
      name: "Retry refresh",
      exact: true,
    });
    const outage = page.getByRole("alert").filter({
      hasText:
        /could not refresh\. Please retry\. Your last loaded view is retained\./i,
    });
    const triggerFailure = async () => {
      fail = true;
      await page.evaluate(() =>
        window.dispatchEvent(new Event("docked-app-resume")),
      );
      await expect(outage).toBeVisible();
      await expect(refresh).toBeEnabled();
      fail = false;
    };
    await triggerFailure();
    let release!: () => void;
    held = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      await refresh.click();
      await expect(refresh).toBeDisabled();
      await page.screenshot({
        path: `${out}/loading-${width}.png`,
        fullPage: true,
      });
    } finally {
      release();
      held = null;
    }
    await expect(outage).toHaveCount(0);
    await expect(page.getByText("Updated from the server.")).toBeVisible();
    await triggerFailure();
    await page.screenshot({
      path: `${out}/error-${width}.png`,
      fullPage: true,
    });
    await refresh.click();
    await expect(outage).toHaveCount(0);
    await expect(page.getByText("Updated from the server.")).toBeVisible();
    await page.screenshot({
      path: `${out}/success-${width}.png`,
      fullPage: true,
    });
    await page.evaluate(() =>
      Reflect.get(window, "renderFantasy")("cards", true),
    );
    // The archived football preference is unsupported in the current workspace.
    await expect(
      page.getByRole("heading", { name: "EPL · Coming soon", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("navigation", { name: "Sport", exact: true })
      .getByRole("button", { name: "American Football", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "My collection",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByText("0 matching cards", { exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: `${out}/empty-projection-${width}.png`,
      fullPage: true,
    });
    expect(errors).toEqual([]);
  });
