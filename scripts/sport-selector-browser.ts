// Run with a fresh loopback sport-selector-preview.ts instance on port 4327.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { build } from "esbuild";
import { chromium, expect, webkit, type Browser, type Page } from "@playwright/test";

const origin = "http://127.0.0.1:" + Number(process.argv[2] ?? 4327);
const output = process.env.SPORT_SCREENSHOTS ?? "test-results/sport-selector";
const play = origin + "/fantasy/play";
const errors: string[] = [];
const nav = (page: Page) => page.locator(".sport-shortcuts");
const star = (page: Page, id: string) => page.locator('[data-pin="' + id + '"]');
const more = (page: Page) => nav(page).getByRole("button", { name: "More" });
const active = (page: Page) => nav(page).locator('[aria-pressed="true"]');

async function pageAt(browser: Browser, width: number, height: number) {
  const page = await browser.newPage({
    viewport: { width, height }, isMobile: width < 700, hasTouch: width < 1000,
    serviceWorkers: "block", reducedMotion: width === 320 ? "reduce" : "no-preference",
  });
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", route => route.request().url().startsWith(origin + "/")
    ? route.continue() : route.abort());
  return page;
}
async function capture(page: Page, name: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().filter(animation =>
    animation.effect?.getComputedTiming().iterations === 1).map(a => a.finished.catch(() => {}))));
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  assert(await page.locator(".sport-shortcuts button, .sport-choice, .sport-star").evaluateAll(items =>
    items.every(n => n.clientHeight >= 42 && n.scrollWidth <= n.clientWidth + 1)));
  await page.screenshot({ path: output + "/" + name + ".png", animations: "disabled" });
}
async function ready(page: Page, link: string) {
  await page.goto(link);
  await expect(more(page)).toBeEnabled({ timeout: 20000 });
  await expect(page.locator(".lineup-guide")).toBeVisible({ timeout: 25000 });
  await expect(page.getByText(/Positions have changed/)).toHaveCount(0);
}

// Inject inert fixture IDs into this isolated browser bundle only. The server
// and production registry never accept a fourth sport or any commands for it.
async function capacity(browser: Browser) {
  const page = await pageAt(browser, 390, 844);
  const shim = "./tests/fixtures/community-framework-shim.tsx";
  const synthetic = Array.from({ length: 20 }, (_, i) => "fixture" + i);
  const bundle = await build({
    stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
      import { sportRegistry } from "./src/core/sport-directory";
      import "./tests/fixtures/sport-selector-preview";
      for (const id of ${JSON.stringify(synthetic)}) sportRegistry.push({
        id, name: "Test sport " + id.slice(7), short: "Test", available: true, aliases: [],
        icon: "grid", theme: "nfl", order: 100
      });
    ` },
    bundle: true, write: false, platform: "browser", jsx: "automatic",
    alias: { "next/link": shim, "next/navigation": shim },
    loader: { ".css": "empty", ".module.css": "empty" },
    define: { "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_CUSTOMER_BRAND": '"dynasty-deck"', "process.env": "{}" },
  });
  await page.route(origin + "/fixture.js", route => route.fulfill({ contentType: "text/javascript", body: bundle.outputFiles[0].text }));
  await page.route(origin + "/api/public-gameplay", route =>
    route.fulfill({ json: { allowed: ["nfl", "afl", "nrl", ...synthetic] } }));
  await ready(page, play + "?sport=afl");
  await more(page).click();
  assert(await page.locator(".sport-list").evaluate(n => n.scrollHeight > n.clientHeight));
  await star(page, "fixture0").click();
  const question = page.getByText("Which favourite would you like to replace?");
  await expect(question).toBeVisible();
  await capture(page, "03-replace");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(star(page, "fixture0")).toBeFocused();
  await star(page, "fixture0").click();
  await page.locator('[data-replace="afl"]').click();
  await expect(active(page)).toHaveText("AFL");
  await expect(star(page, "afl")).toHaveAttribute("aria-pressed", "false");
  await page.locator(".sport-choice").filter({ hasText: "American Football" }).click();
  await expect(nav(page).locator("button")).toHaveText(["NFL", "Test", "NRL", "More"]);
  await page.close();
}

async function run() {
  mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  try {
    const page = await pageAt(browser, 390, 844);
    const writes: string[] = [];
    page.on("request", req => { if (req.method() !== "GET") writes.push(new URL(req.url()).pathname); });
    await ready(page, play + "?sport=afl");
    await expect(nav(page).locator("button")).toHaveText(["NFL", "AFL", "NRL", "More"]);
    await capture(page, "01-default");
    await more(page).click();
    await expect(page.locator(".sport-star[aria-pressed=true]")).toHaveCount(3);
    await capture(page, "02-directory");
    const search = page.getByRole("searchbox");
    await search.fill("gridiron");
    await expect(page.locator(".sport-choice")).toHaveText(["American Football"]);
    await search.fill("NBA");
    await expect(page.getByText("No matching sports.")).toBeVisible();
    await search.fill("");
    await page.keyboard.press("Escape");
    await expect(more(page)).toBeFocused();
    await more(page).click();
    await star(page, "nrl").click();
    await expect(active(page)).toHaveText("AFL");
    await expect(star(page, "nrl")).toHaveAttribute("aria-pressed", "false");
    const saved = page.waitForResponse(r => r.url().endsWith("/api/sport-preferences") && r.ok());
    await page.locator(".sport-choice").filter({ hasText: "Rugby League" }).click();
    await expect(active(page)).toHaveText("NRL");
    await expect(page.locator(".community-shell")).toHaveAttribute("data-sport-tone", "nrl");
    await expect(page.locator(".lineup-guide")).toBeVisible();
    await capture(page, "04-unpinned");
    await saved;
    assert(writes.every(path => path === "/api/sport-preferences"));
    const desktop = await pageAt(browser, 1366, 900);
    await ready(desktop, play);
    await expect(active(desktop)).toHaveText("NRL");
    await more(desktop).click();
    await expect(star(desktop, "nrl")).toHaveAttribute("aria-pressed", "false");
    await capture(desktop, "06-desktop");
    await desktop.close();
    await page.reload();
    await expect(active(page)).toHaveText("NRL");
    await more(page).click();
    await star(page, "nrl").click();
    await expect(star(page, "nrl")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await page.route("**/api/sport-preferences", route => route.abort());
    await nav(page).getByText("NFL").click();
    await expect(page.locator(".community-shell")).toHaveAttribute("data-sport-tone", "nfl");
    await expect(page.getByText(/haven’t synced/)).toBeVisible();
    await page.unroute("**/api/sport-preferences");
    const retried = page.waitForResponse(r => r.url().endsWith("/api/sport-preferences") && r.ok());
    await page.evaluate(() => dispatchEvent(new Event("online")));
    await retried;
    await expect(page.getByText(/haven’t synced/)).toHaveCount(0);
    await page.close();
    for (const width of [320, 390, 768]) {
      const light = await pageAt(browser, width, width === 320 ? 640 : 844);
      await ready(light, play + "?sport=afl&appearance=light");
      await capture(light, "light-" + width);
      await more(light).click();
      await capture(light, width === 390 ? "05-light" : "light-sheet-" + width);
      await light.close();
    }
    await capacity(browser);
    const denied = await pageAt(browser, 360, 740);
    const reads: string[] = [];
    denied.on("request", r => { if (r.url().includes("/api/fantasy/collection")) reads.push(r.url()); });
    await denied.route(origin + "/api/public-gameplay", route => route.fulfill({ json: { allowed: ["nfl", "basketball"] } }));
    await denied.goto(origin + "/fantasy/cards?sport=afl");
    await expect(nav(denied).locator("button")).toHaveText(["NFL", "More"]);
    await expect.poll(() => reads.length).toBeGreaterThan(0);
    assert(reads.every(r => new URL(r).searchParams.get("sport") === "nfl"));
    await denied.close();
  } finally {
    await browser.close();
  }
  if (process.env.SPORT_WEBKIT) {
    const safari = await webkit.launch({ executablePath: process.env.SPORT_WEBKIT });
    try {
      const phone = await pageAt(safari, 375, 812);
      await ready(phone, play + "?sport=nfl");
      await more(phone).click();
      await capture(phone, "webkit");
      await phone.locator(".sport-choice").filter({ hasText: "Aussie Rules" }).click();
      await expect(active(phone)).toHaveText("AFL");
    } finally { await safari.close(); }
  }
  assert.deepEqual(errors, []);
  console.log("Sport selector browser checks passed");
}
run().catch(error => { console.error(error); process.exitCode = 1; });
