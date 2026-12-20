// Run with tsx scripts/benchmark-sport-switch.ts [baseline-worktree].
// Browser-only production React bundles. All URLs are intercepted with synthetic data.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { chromium, type Browser } from "@playwright/test";
import { bundleCommunityFixture } from "../tests/fixtures/bundle-community";
import { layoutCss } from "../tests/fixtures/layout-css";

const member = "sample-owner";
const accountId = "10000000-0000-4000-8000-000000000001";
const sports = ["nfl", "afl", "nrl"];
const origin = "http://127.0.0.1:48321";
const fixture = "tests/fixtures/lounge-card-sharing.tsx";
type Assets = { bundle: string; css: string };

async function assets(directory: string): Promise<Assets> {
  const cwd = process.cwd();
  try {
    process.chdir(directory);
    process.env.NEXT_PUBLIC_CUSTOMER_BRAND = "dynasty-deck";
    const css = layoutCss() + "\n" + readFileSync("src/components/member-card-grid.css", "utf8");
    return { bundle: await bundleCommunityFixture(fixture), css };
  } finally {
    process.chdir(cwd);
  }
}

async function sample(browser: Browser, assets: Assets, width: number) {
  const page = await browser.newPage({
    viewport: { width, height: 844 },
    isMobile: width < 600,
    hasTouch: width < 600,
    serviceWorkers: "block",
  });
  const errors: string[] = [];
  const requests: Record<string, number> = {};
  let sportPreferences = { accountId, favourites: null, selected: null, recent: [] };
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const path = url.pathname;
    if (path === "/fantasy/cards") return route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en" data-appearance="dark">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <link rel="stylesheet" href="/fixture.css">
        <body><div id="fixture-root"></div><script src="/fixture.js"></script></body></html>`,
    });
    if (path === "/fixture.js") return route.fulfill({ contentType: "text/javascript", body: assets.bundle });
    if (path === "/fixture.css") return route.fulfill({ contentType: "text/css", body: assets.css });
    if (!path.startsWith("/api/")) return route.fulfill({ status: 404, body: "" });
    requests[path] = (requests[path] ?? 0) + 1;
    if (path === "/api/public-gameplay") return route.fulfill({ json: { allowed: sports, sportPreferences } });
    if (path === "/api/sport-preferences") {
      sportPreferences = { ...sportPreferences, ...route.request().postDataJSON() };
      return route.fulfill({ json: { sportPreferences } });
    }
    if (path === "/api/workspace-wallet") return route.fulfill({ json: {
      state: { member, environment: "commercial", wallet: { spendable: 0 }, packs: [] },
    } });
    if (path === "/api/fantasy/collection") {
      const sport = url.searchParams.get("sport");
      const cards = Array.from({ length: 6 }, (_, i) => ({
        id: sport + "-copy-" + i, name: "Sample " + sport + " " + i, tier: "RARE", sport,
        player_id: sport + "-player-" + i, serial: i + 1, max_supply: 5000, team: "Test",
        position: "MID", inventory: "collectible", averageScore: 55 + i,
      }));
      return route.fulfill({ json: {
        sport, member, total: cards.length, filtered: cards.length, counts: { RARE: cards.length },
        teams: ["Test"], positions: ["MID"], cards, next: null, revision: "fixture",
      } });
    }
    return route.fulfill({ json: {} });
  });
  try {
    await page.goto(origin + "/fantasy/cards");
    await page.waitForSelector(".owned-tile", { timeout: 10_000 });
    const result = await page.evaluate(async sports => {
      const samples = [];
      const ticker = {
        delay(ms: number) { return new Promise(resolve => setTimeout(resolve, ms)); },
        frame() { return new Promise<void>(resolve => requestAnimationFrame(() => resolve())); },
      };
      const initial = document.querySelector(".community-shell");
      if (!initial) throw Error("Missing app shell");
      const buttons = 'nav[aria-label="Sport"] button[aria-pressed]';
      if (document.querySelectorAll(buttons).length !== 3) throw Error("Unexpected sports");
      for (let i = 1; i <= 18; i++) {
        const index = i % 3;
        const sport = sports[index];
        const button = document.querySelectorAll<HTMLButtonElement>(buttons)[index];
        await ticker.delay(240);
        await ticker.frame();
        // Record when React has committed the active button and theme. Timers alone
        // can run after the browser has also drawn and processed a collection read.
        const start = performance.now();
        const commit = await new Promise<number>((resolve, reject) => {
          const timeout = setTimeout(() => reject(Error("Switch failed: " + sport)), 4000);
          const observer = new MutationObserver(() => {
            if (initial.getAttribute("data-sport-tone") !== sport ||
                document.querySelectorAll(buttons)[index]?.getAttribute("aria-pressed") !== "true") return;
            observer.disconnect();
            clearTimeout(timeout);
            resolve(performance.now() - start);
          });
          observer.observe(initial, { attributeFilter: ["data-sport-tone", "aria-pressed"], subtree: true });
          button.click();
        });
        await ticker.frame(); // The first frame after the committed selection has had a chance to paint.
        const frameMs = performance.now() - start;
        while (document.querySelectorAll('.owned-tile[data-card-id^="' + sport + '-"]').length !== 6) {
          if (performance.now() - start > 4000) throw Error("Cards did not update for " + sport);
          await ticker.frame();
        }
        if (i > 3) samples.push({ commit, frameMs, cards: performance.now() - start });
        if (document.querySelector(".community-shell") !== initial) throw Error("Shell remounted");
      }
      await ticker.delay(1000);
      return samples;
    }, sports);
    assert.equal(requests["/api/public-gameplay"], 1);
    assert.equal(requests["/api/fantasy/collection"], 19);
    assert.deepEqual(errors, []);
    return { result, requests };
  } catch (error) {
    console.error({ errors, requests, body: (await page.locator("body").innerText()).slice(0, 300) });
    throw error;
  } finally {
    await page.close();
  }
}

function summary(values: number[]) {
  values.sort((a, b) => a - b);
  const percentile = (p: number) => Number(values[Math.ceil(values.length * p) - 1].toFixed(1));
  return { median: percentile(.5), p95: percentile(.95) };
}

async function main() {
  const dirs = process.argv[2] ? [resolve(process.argv[2]), process.cwd()] : [process.cwd()];
  const builds = [];
  for (const dir of dirs) builds.push({ dir, ...await assets(dir) });
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  try {
    console.log("Chromium", browser.version());
    for (const width of [390, 1366]) {
      const results = new Map<string, Awaited<ReturnType<typeof sample>>[]>();
      for (const build of [...builds, ...builds.toReversed()]) {
        const entry = await sample(browser, build, width);
        results.set(build.dir, [...(results.get(build.dir) ?? []), entry]);
      }
      for (const [directory, entries] of results) {
        const values = entries.flatMap(entry => entry.result);
        console.log(JSON.stringify({
          directory, width, switches: values.length,
          commitMs: summary(values.map(v => v.commit)),
          nextFrameMs: summary(values.map(v => v.frameMs)),
          cardsMs: summary(values.map(v => v.cards)),
          requestsPerRun: entries.map(entry => entry.requests),
        }));
      }
    }
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
