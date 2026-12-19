import { test, expect } from "@playwright/test";
import { dynastyDeckBrand } from "../../src/brand/customer-brand";
import { customerAppearance } from "../../src/core/customer-appearance";
import path from "node:path";
import { readFile, mkdir } from "node:fs/promises";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import AxeBuilder from "@axe-core/playwright";
import { existsSync } from "node:fs";
test.skip(
  !existsSync("private-data/nfl-worker/owner-state.json"),
  "Requires the actual isolated hosted NFL read model; pure formation tests run without credentials",
);
test("NFL field selection, FLEX, replacement, confirmed save and honest points/EPL states", async ({
  page,
}) => {
  test.setTimeout(120000);
  const state = JSON.parse(
    await readFile("private-data/nfl-worker/owner-state.json", "utf8"),
  );
  // Local interaction fixture uses the actual read model, but no request reaches the backend.
  state.admin = false;
  state.entries = [];
  state.results = [];
  state.round_details = [];
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let saves = 0;
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://nfl.example.invalid") return route.abort();
    if (url.pathname === "/api/sports-beta")
      return route.fulfill({ json: { allowed: [] } });
    if (url.pathname === "/api/fantasy") {
      if (route.request().method() === "POST") {
        const input = route.request().postDataJSON();
        expect(input.action).toBe("save_lineup");
        expect(input.payload.cards).toHaveLength(7);
        state.entries = [
          {
            user_id: state.user_id,
            competition_id: state.competitions[0].id,
            cards: input.payload.cards,
          },
        ];
        saves++;
      }
      return route.fulfill({ json: { state, result: { saved: true } } });
    }
    if (url.pathname === "/fixture")
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html lang="en" data-scroll-behavior="smooth" data-appearance="${customerAppearance()}"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>NFL local interaction acceptance</title></head><body class="fantasy-mode"${dynastyDeckBrand ? ' data-brand-preview="dynasty-deck"' : ""}><div id="fixture-root"></div></body></html>`,
      });
    const root = path.resolve("public");
    const file = path.resolve(root, "." + url.pathname);
    if (!file.startsWith(root + path.sep)) return route.abort();
    try {
      return route.fulfill({ body: await readFile(file) });
    } catch {
      return route.abort();
    }
  });
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto("https://nfl.example.invalid/fixture");
  const layout = await readFile("src/app/layout.tsx", "utf8");
  const sheets = [...layout.matchAll(/import "\.\/([^"\n]+\.css)"/g)];
  const css = await Promise.all(
    sheets.map(([, file]) => readFile("src/app/" + file, "utf8")),
  );
  await page.addStyleTag({ content: css.join("\n") });
  await page.evaluate((s) => Reflect.set(window, "ownerQaState", s), state);
  await page.addScriptTag({
    content: await bundleCommunityFixture(
      "tests/fixtures/fantasy-acceptance.tsx",
    ),
  });
  await page.evaluate(() => Reflect.get(window, "renderFantasy")("play"));
  const sports = page.getByRole("navigation", { name: "Sport", exact: true });
  const nfl = sports.getByRole("button", {
    name: "American Football",
    exact: true,
  });
  await expect(nfl).toHaveAttribute("aria-pressed", "true");
  await expect(nfl).toBeEnabled();
  for (let i = 0; i < 7; i++) {
    await page.locator(".field-player.empty-slot").first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.locator(".player-picker > button").first().click();
  }
  await expect(
    page.getByRole("button", { name: "Save Team", exact: true }),
  ).toBeEnabled();
  await expect(page.getByText("7/7 selected")).toBeVisible();
  await page.locator(".field-player").first().click();
  await page.getByPlaceholder("Search your eligible cards").fill("zzzzz");
  await expect(page.locator(".player-picker > button")).toHaveCount(0);
  await page.getByPlaceholder("Search your eligible cards").fill("");
  await page.locator(".player-picker > button").last().click();
  await page.getByRole("button", { name: "Save Team", exact: true }).click();
  await expect(page.getByText(/Team saved on the server/)).toBeVisible();
  expect(saves).toBe(1);
  await page.getByRole("button", { name: "List view", exact: true }).click();
  await expect(page.locator(".field-list")).toBeVisible();
  // Test both views before leaving the workspace. Returning via sport
  // navigation remounts the picker in its default field view.
  await page.getByRole("button", { name: "Field view", exact: true }).click();
  await expect(page.locator(".field-player.empty-slot")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "List view", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "View Points", exact: true }).click();
  await expect(
    page.getByText("No saved scoring lineup available"),
  ).toBeVisible();
  // EPL left the sport switcher. A historical link must remain explicit.
  await expect(sports.getByRole("button", { name: "EPL" })).toHaveCount(0);
  await page.evaluate(() => {
    history.replaceState(null, "", "?sport=football");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(
    page.getByRole("heading", { name: "EPL · Coming soon", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "This sport is unavailable. Choose American Football to view your cards and competitions.",
      { exact: true },
    ),
  ).toBeVisible();
  await nfl.click();
  await expect(nfl).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Pick Team", exact: true }).click();
  await mkdir("docs/qa/nfl-member", { recursive: true });
  await expect(
    page.getByRole("button", { name: "List view", exact: true }),
  ).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: "docs/qa/nfl-member/nfl-selected-s24.png",
    fullPage: true,
  });
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(axe.violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth + 1,
    ),
  ).toBe(false);
  expect(errors).toEqual([]);
});
