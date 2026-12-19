const evidence = process.env.DOCKED_VISUAL_EVIDENCE ?? "docs/qa/mobile-cleanup";
import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdir, readFile } from "node:fs/promises";
import { expectedProductName } from "./expected-brand";
const base = process.env.DOCKED_LOCAL_VISUAL_ORIGIN ?? "http://127.0.0.1:3023";

async function localVisual(context: BrowserContext) {
  expect(new URL(base).hostname).toBe("127.0.0.1");
  await context.route("**/*", (r) =>
    new URL(r.request().url()).origin === base ? r.continue() : r.abort(),
  );
  // The standalone visual server predates the card viewer and pack result CSS.
  const layout = await readFile("src/app/layout.tsx", "utf8");
  const styles = [
    ...Array.from(
      layout.matchAll(/import "\.\/(.+?\.css)";/g),
      ([, file]) => "src/app/" + file,
    ),
    "src/app/pack-cinematic.css",
    "src/app/pack-cinema-v2.css",
    "src/components/member-pack-result.css",
    "src/components/member-pack-shop.css",
  ];
  const css = (
    await Promise.all(styles.map((path) => readFile(path, "utf8")))
  ).join("\n");
  await context.route(base + "/fixture.css", (r) =>
    r.fulfill({ contentType: "text/css", body: css }),
  );
  await context.route(base + "/api/fantasy/card-history?*", (r) =>
    r.fulfill({
      json: {
        season: "2026",
        seasons: ["2026"],
        played: 0,
        averageBase: null,
        bestBase: null,
        rows: [{ week: 7, base: null, status: "Scheduled", updatedAt: null }],
      },
    }),
  );
}

async function mysteryCard(page: Page, index: number) {
  await expect(page.locator(".pack-count")).toHaveText(
    `Card ${index + 1} of 9`,
  );
  await expect(
    page.locator('.cinema-v2[data-pack-reveal-phase="mystery"]'),
  ).toBeVisible();
  const reveal = page.getByRole("button", { name: "Reveal card", exact: true });
  await expect(reveal).toBeInViewport();
  return reveal;
}
test("touch viewport, compact pack discovery and keyboard-safe reveal controls", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 360, height: 780 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  await localVisual(context);
  const page = await context.newPage();
  await page.goto(base + "/fantasy/cards");
  await page.getByRole("link", { name: /Open packs/ }).tap();
  await page.locator("summary").filter({ hasText: "My packs & history" }).tap();
  await expect(
    page.getByText("No unopened packs.", { exact: false }),
  ).toBeVisible();
  await page.goto(base + "/fantasy/reveal");
  await page.getByRole("button", { name: "Open nine-card preview" }).tap();
  await (await mysteryCard(page, 0)).tap();
  await expect(
    page.getByRole("button", { name: "Next Card →", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Next Card →", exact: true }).tap();
  await expect(page.getByText("Card 2 of 9", { exact: true })).toBeVisible();
  await (await mysteryCard(page, 1)).tap();
  await page.setViewportSize({ width: 360, height: 640 });
  await expect(
    page.getByRole("button", { name: "Next Card →", exact: true }),
  ).toBeEnabled();
  const bounds = await page.locator(".cinema-v2-front").boundingBox();
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(640);
  await page.getByRole("button", { name: "Close panel" }).tap();
  await page
    .getByRole("button", { name: "Skip All & Exit", exact: true })
    .tap();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await context.close();
});
test.beforeEach(async ({ context }) => {
  await localVisual(context);
});
test("mobile/desktop hierarchy, card details, independent drafts, explicit social posting", async ({
  page,
}) => {
  await mkdir(evidence, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  for (const width of [412, 1440]) {
    await page.setViewportSize({ width, height: 815 });
    for (const tab of ["play", "cards", "social", "market"]) {
      await page.goto(base + "/fantasy/" + tab);
      await page.waitForTimeout(350);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: `${evidence}/after-${tab}-${width}.png`,
      });
    }
  }
  await page.setViewportSize({ width: 412, height: 815 });
  await page.goto(base + "/fantasy/play");
  await page.getByRole("button", { name: /QB1: / }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Save Draft", exact: true }).click();
  await expect(
    page.getByText("Draft saved. Your competition entry has not changed."),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Enter Competition", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Update Team", exact: true }),
  ).toBeDisabled();
  const salaryTeam = await page.locator(".seven-field").innerText();
  // Cover both ends of the multiplier range on the actual All-Star lineup.
  await page.evaluate(() => {
    const key = "docked:local-visual-state:v1";
    const state = JSON.parse(sessionStorage.getItem(key)!);
    const icon = {
      ...state.cards[3],
      id: "visual-icon",
      tier: "ICON",
      serial: 1,
      max_supply: 1,
    };
    state.cards.push(icon);
    state.seven.inventory.push(icon);
    const open = state.seven.drafts.find(
      (d: { competition_id: string }) => d.competition_id === "visual-round-1",
    );
    open.selections.find((p: { slot: string }) => p.slot === "WR1").card =
      icon.id;
    sessionStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await page
    .getByRole("button", { name: "All-Star No salary cap", exact: true })
    .click();
  await expect(page.locator(".seven-budget")).toHaveText("No salary cap");
  await expect(page.getByRole("button", { name: /^QB1: Alex/ })).toContainText(
    "1.0×",
  );
  await expect(
    page.getByRole("button", { name: /^WR1: Casey Rivers, ICON/ }),
  ).toContainText("1.5×");
  await expect(
    page.getByRole("button", { name: "Enter Competition", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Traditional $4.4m salary cap", exact: true })
    .click();
  expect(await page.locator(".seven-field").innerText()).toBe(salaryTeam);
  await page.goto(base + "/fantasy/cards");
  await page.getByRole("button", { name: /View Alex.*card details/ }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Alex Northbridge-Wellington",
  );
  await page.keyboard.press("Escape");
  await page.goto(base + "/fantasy/social");
  let posts = 0;
  const keys: string[] = [];
  await page.route("**/api/community", async (r) => {
    posts++;
    keys.push(r.request().postDataJSON().idempotencyKey);
    await r.fulfill({ status: 503, json: { error: "Local recovery test" } });
  });
  const composer = page.getByRole("textbox", {
    name: `Post to ${expectedProductName}`,
    exact: true,
  });
  await composer.fill("Local only unsent draft");
  expect(posts).toBe(0);
  await page.getByRole("button", { name: "Preview post", exact: true }).click();
  const post = page
    .getByRole("dialog")
    .getByRole("button", { name: "Post", exact: true });
  await post.click();
  await expect(page.getByRole("dialog").getByRole("status")).toContainText(
    "Local recovery test",
  );
  await expect(composer).toHaveValue("Local only unsent draft");
  await post.click();
  await expect.poll(() => posts).toBe(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[0]).toBe(keys[1]);
  expect(errors).toEqual([]);
});
test("nine distinct animations, short viewport fit, rapid taps, skip and reopen recording", async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 412, height: 720 },
    recordVideo: {
      dir: "tmp/mobile-reveal-video",
      size: { width: 412, height: 720 },
    },
  });
  await localVisual(context);
  const page = await context.newPage();
  let mutations = 0;
  page.on("request", (r) => {
    if (r.method() === "POST") mutations++;
  });
  await page.goto(base + "/fantasy/reveal");
  await page.getByRole("button", { name: "Open nine-card preview" }).click();
  for (let i = 0; i < 3; i++) {
    await (await mysteryCard(page, i)).click();
    await expect(
      page.locator('[data-pack-reveal-phase="flipping"]'),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Next Card →", exact: true }),
    ).toBeEnabled();
    const rect = await page.locator(".cinema-v2-front").boundingBox();
    expect(rect!.y).toBeGreaterThan(0);
    expect(rect!.y + rect!.height).toBeLessThan(720);
    await expect
      .poll(() =>
        page.locator("dialog").evaluate((e) => e.scrollHeight - e.clientHeight),
      )
      .toBeLessThanOrEqual(1);
    if (i === 1)
      await page.screenshot({
        path: `${evidence}/reveal-second.png`,
      });
    if (i < 2)
      await page
        .getByRole("button", { name: "Next Card →", exact: true })
        .click({ clickCount: 3 });
  }
  await page.getByRole("button", { name: "Reveal All" }).click();
  await expect(page.locator(".pack-summary li")).toHaveCount(9);
  await page.getByRole("button", { name: "Close panel" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Open nine-card preview" }).click();
  await expect(page.locator(".pack-summary li")).toHaveCount(9);
  await page
    .getByRole("button", { name: "Replay saved result · no new cards" })
    .click();
  for (let i = 0; i < 9; i++) {
    await (await mysteryCard(page, i)).click();
    const next = page.getByRole("button", {
      name: i === 8 ? "View Pack Summary" : "Next Card →",
      exact: true,
    });
    await expect(next).toBeEnabled();
    await next.click();
  }
  expect(mutations).toBe(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page
    .getByRole("button", { name: "Replay saved result · no new cards" })
    .click();
  await (await mysteryCard(page, 0)).click();
  await expect(
    page.locator('[data-pack-reveal-phase="revealed"]'),
  ).toBeVisible();
  for (const height of [915, 720, 640]) {
    await page.setViewportSize({ width: 412, height });
    await expect
      .poll(() =>
        page.locator("dialog").evaluate((e) => e.scrollHeight - e.clientHeight),
      )
      .toBeLessThanOrEqual(1);
  }
  const axe = await new AxeBuilder({ page }).include("dialog").analyze();
  expect(axe.violations).toEqual([]);
  await page.addStyleTag({ content: "html{font-size:32px}" });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(page.getByRole("button", { name: "Close panel" })).toBeVisible();
  await page.screenshot({
    path: `${evidence}/reveal-enlarged-text.png`,
  });
  await context.close();
  await page.video()!.saveAs(`${evidence}/nine-card-reveal.webm`);
});

test("compact lineup profile and explicit transfer retain independent drafts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 815 });
  await page.goto(base + "/fantasy/play");
  const te = page.getByRole("button", { name: /TE1: Taylor West/ });
  await expect(te).toContainText("Pittsburgh");
  await expect(te).toContainText("1.1×");
  await expect(te).not.toContainText("600,000");
  await expect(te.locator("svg text")).toHaveText("84"); // Explicit synthetic verified metadata.
  await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(0);
  await page
    .locator(".seven-field")
    .screenshot({ path: `${evidence}/lineup-refined.png` });
  await te.click();
  const profile = page.getByRole("dialog");
  await expect(profile).toContainText("Pittsburgh");
  await expect(profile).toContainText("Fantasy salary");
  await expect(profile).toContainText("600,000");
  await profile
    .getByRole("button", {
      name: "Front of Taylor West card. Show player statistics.",
      exact: true,
    })
    .click();
  await expect(profile.locator(".statistics-summary dd")).toHaveText([
    "—",
    "—",
    "0",
  ]);
  await expect(profile.getByRole("row", { name: /^7 / })).toContainText(
    "Pending",
  );
  await profile.screenshot({
    path: `${evidence}/player-profile.png`,
  });
  expect(
    (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze())
      .violations,
  ).toEqual([]);
  await page
    .getByRole("button", { name: "Replace player", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveAccessibleName("Choose TE1");
  // The picker now excludes wrong positions before selection.
  await expect(
    page
      .locator(".seven-candidate")
      .filter({ hasText: "Alex Northbridge-Wellington" }),
  ).toHaveCount(0);
  await page
    .locator(".seven-candidate")
    .filter({ hasText: "Taylor West" })
    .click();
  await expect(profile).toHaveAccessibleName("Taylor West");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveAccessibleName("Choose TE1");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: /WR1: Casey Rivers/ }).click();
  await expect(profile).toContainText("Fantasy salary 650,000");
  await page
    .getByRole("button", { name: "Replace player", exact: true })
    .click();
  const duplicate = page
    .locator(".seven-candidate")
    .filter({ hasText: "Morgan Lane" });
  await expect(duplicate).toContainText("Select only one card of each player.");
  await expect(duplicate).toBeDisabled();
  await page
    .locator(".seven-candidate")
    .filter({ hasText: "Blake Hill" })
    .click();
  await expect(profile).toContainText("Fantasy salary 600,000");
  await expect(profile).toContainText("Remaining after replacement 350,000");
  await page.getByRole("button", { name: "Use this player" }).click();
  await expect(
    page.getByRole("button", { name: /WR1: Blake Hill/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save Draft", exact: true }).click();
  await expect(
    page.getByText("Draft saved. Your competition entry has not changed."),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: /WR1: Blake Hill/ }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "All-Star No salary cap", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: /WR1: Casey Rivers/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: /WR1: Casey Rivers/ }).click();
  await page
    .getByRole("button", { name: "Replace player", exact: true })
    .click();
  await expect(profile).toContainText("No salary restriction");
  await page
    .locator(".seven-candidate")
    .filter({ hasText: "Blake Hill" })
    .click();
  await expect(page.getByRole("dialog")).not.toContainText(
    "Remaining after replacement",
  );
  await expect(
    page.getByRole("button", { name: "Use this player" }),
  ).toBeEnabled();
});
test("locked player profile remains readable without transfer or removal", async ({
  page,
}) => {
  await page.goto(base + "/fantasy/play");
  await page
    .getByRole("button", { name: "Enter Competition", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Update Team", exact: true }),
  ).toBeVisible();
  await page.evaluate(() => {
    const key = "docked:local-visual-state:v1";
    const state = JSON.parse(sessionStorage.getItem(key)!);
    const entry = state.seven.entries.find(
      (e: { competition_id: string }) => e.competition_id === "visual-round-0",
    );
    entry.snapshot[0].kickoff = new Date(
      Date.parse(state.seven.server_time) - 1000,
    ).toISOString();
    sessionStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  const qb = page.getByRole("button", { name: /QB1: .*locked/ });
  await expect(qb).toBeEnabled();
  await qb.click();
  await expect(page.getByRole("dialog")).toContainText("Locked ·");
  await expect(
    page.getByRole("button", { name: "Replace player", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", {
      name: "Front of Alex Northbridge-Wellington card. Show player statistics.",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("region", {
      name: "Alex Northbridge-Wellington player statistics",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Remove from lineup" }),
  ).toHaveCount(0);
});

test("pack chances show only per-card rarity percentages with separate terms", async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 815 });
  await page.goto(base + "/fantasy/test-wallet?view=packs#packs");
  const disclosures = page.locator(".pack-disclosures").first();
  const chances = disclosures
    .locator("details")
    .filter({ has: page.locator("summary", { hasText: /^Rarity Chances$/ }) });
  await chances.locator("summary").click();
  await expect(chances.getByRole("columnheader")).toHaveCount(2);
  await expect(chances.locator("caption")).toHaveText(
    "Per card · before supply checks",
  );
  await expect(chances).toContainText("Rare");
  await expect(chances).toContainText("%");
  await expect(chances).not.toContainText("active catalogue");
  await expect(chances).not.toContainText("At least one");
  await expect(
    disclosures
      .locator("details")
      .filter({ hasText: "Pack Details" })
      .locator("summary"),
  ).toHaveText("Pack Details");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await chances.screenshot({
    path: `${evidence}/rarity-chances.png`,
  });
});
