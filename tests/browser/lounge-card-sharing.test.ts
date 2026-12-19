import { expectedProductName } from "./expected-brand";
import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import { packFixtureMarkup } from "../fixtures/pack-browser";
import { previewPackReceipt } from "../../src/components/pack-opening-preview";
import { customerSports } from "../../src/core/customer-sports";
import { rarities, rarityRule } from "../../src/core/card-rarity";
import { type CollectionCard } from "../../src/core/owned-collection";
import type { LoungeMessage } from "../../src/core/locker-room";

const evidence = process.env.DOCKED_LOUNGE_SHARE_EVIDENCE;
const baseline = process.env.DOCKED_LOUNGE_SHARE_BASELINE;
const viewer = "sample-owner";
const names = { afl: "Isaac Heeney", nfl: "Sample receiver", nrl: "Sample fullback" };
test.use({ isMobile: true, hasTouch: true });

let assets: { bundle: string; css: string };
test.beforeAll(async () => {
  const overrides: Record<string, string> = {};
  if (baseline) {
    if (!/^[a-f0-9]{40}$/.test(baseline)) throw Error("Use the full baseline commit SHA.");
    for (const name of ["pack-pull-preview", "pack-pull-share", "locker-room"]) {
      const file = "src/components/" + name + ".tsx";
      overrides[resolve(file)] = execFileSync("git", ["show", baseline + ":" + file], { encoding: "utf8" });
    }
  }
  const layout = await readFile("src/app/layout.tsx", "utf8");
  const paths = [...layout.matchAll(/import "\.\/([^"\n]+\.css)"/g)].map(m => "src/app/" + m[1]);
  const css = await Promise.all([...paths, "src/components/locker-room.module.css"].map(file => readFile(file, "utf8")));
  assets = {
    bundle: await bundleCommunityFixture("tests/fixtures/lounge-card-sharing.tsx", overrides),
    css: css.join("\n").replace(/:global\(([^)]+)\)/g, "$1"),
  };
  if (evidence) await mkdir(evidence, { recursive: true });
});

async function capture(page: Page, name: string) {
  if (evidence) await page.screenshot({
    path: resolve(evidence, name + ".png"), animations: "disabled",
    style: "* { -webkit-tap-highlight-color: transparent !important }",
  });
}

for (const [index, sport] of customerSports.entries()) {
  test("My Cards posts each " + sport + " rarity to the chosen eligible lounge", async ({ page }) => {
    test.skip(Boolean(baseline && sport !== "afl"));
    test.setTimeout(180000);
    page.setDefaultTimeout(8000);
    await page.setViewportSize(index === 0 ? { width: 320, height: 667 } : index === 1 ? { width: 360, height: 740 } : { width: 390, height: 844 });
    const opened: string[] = [];
    let sends = 0;
    let card: CollectionCard;
    let rows: LoungeMessage[] = [];
    const sent = new Map<string, string>();
    // Hold only the two-tab mock responses until both enabled buttons have
    // submitted. Otherwise the storage event can retire one tab's draft first.
    let overlap: { intent: string; arrivals: number; ready: Promise<void>; release: () => void } | undefined;
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (...args) {
        document.documentElement.dataset.cardImageExports = String(Number(document.documentElement.dataset.cardImageExports || 0) + 1);
        return original.apply(this, args);
      };
    });
    await page.context().route("https://fixture.invalid/**", async route => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      if (path.startsWith("/brand/")) return route.fulfill(await packFixtureMarkup(path));
      if (path === "/fixture.js") return route.fulfill({ contentType: "application/javascript", body: assets.bundle });
      if (path === "/fixture.css") return route.fulfill({ contentType: "text/css", body: assets.css });
      if (path === "/api/workspace-wallet") return route.fulfill({ json: {
        state: { member: viewer, environment: "commercial", wallet: { spendable: 0 }, packs: [] },
      } });
      if (path === "/api/locker-room/push") return route.fulfill({ json: { available: true } });
      if (path === "/api/fantasy/collection") {
        return route.fulfill({ json: {
          member: viewer, sport: url.searchParams.get("sport"), cards: [card], total: 1, filtered: 1,
          teams: [card.team], positions: [card.position], counts: { [card.tier]: 1 }, next: null, revision: "fixture",
        } });
      }
      if (path === "/api/locker-room") {
        if (url.searchParams.get("scope") === "card-draft") {
          return route.fulfill({ json: { member: viewer,
            sport: url.searchParams.get("card") === card.id && !sent.has(url.searchParams.get("intent") ?? "") ? sport : null } });
        }
        const input = route.request().postDataJSON();
        if (input?.action === "presence") return route.fulfill({ json: {
          viewer, counts: { main: 0, afl: 0, nfl: 0, nrl: 0, lobby: 0 }, members: [],
        } });
        if (input?.action === "send") {
          expect(input.input.cardId).toBe(card.id);
          expect(["main", sport]).toContain(input.input.channel);
          expect(input.input.body).toBe("");
          if (overlap) {
            const pair = overlap;
            expect(input.input.requestId).toBe(pair.intent);
            if (++pair.arrivals === 2) pair.release();
            await pair.ready;
          }
          const old = sent.get(input.input.requestId);
          if (old) return route.fulfill({ json: { id: old } });
          const id = randomUUID();
          sent.set(input.input.requestId, id);
          sends++;
          rows = [{
            announcement: false, id, profileId: viewer, displayName: "Sample member",
            created: new Date().toISOString(), channel: input.input.channel, body: "", card, reactions: [], replyTo: null,
          }];
          return route.fulfill({ json: { id: rows[0].id } });
        }
        return route.fulfill({ json: {
          viewer, messages: rows, unread: [], warning: null, more: false,
          preferences: { guidelines: "locker-room-v1", announcement: "off", replies: false, rare_pulls: false, community: false },
        } });
      }
      if (path.endsWith("/events")) return route.fulfill({ contentType: "text/event-stream", body: "data: ready\n\n" });
      if (path.startsWith("/api/")) return route.fulfill({ json: { allowed: ["afl", "nrl"], rows: [], seasons: [], scores: [], eligibility: { allowed: false, reason: "Fixture" } } });
      if (!route.request().isNavigationRequest()) return route.fulfill({ status: 404 });
      opened.push(path);
      return route.fulfill({ contentType: "text/html", body: '<!doctype html><html lang="en"><head><title>Docked card sharing</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body class="fantasy-mode"><div id="fixture-root"></div><script src="/fixture.js"></script></body></html>' });
    });
    for (const [tierIndex, tier] of rarities.entries()) {
      card = {
        ...previewPackReceipt(sport).cards[0], id: randomUUID(), name: names[sport], tier,
        verifiedJerseyNumber: null, max_supply: rarityRule(tier).lifetimeCap ?? 0,
        inventory: "collectible", acquired_at: "2026-12-01T00:00:00Z",
      };
      rows = [];
      await page.goto("https://fixture.invalid/fantasy/cards?sport=" + sport);
      await page.getByRole("button", { name: "View " + card.name + " card details" }).tap();
      await page.getByRole("button", { name: "Share " + card.name }).tap();
      const link = page.getByRole("link", { name: "Share to Locker Room" });
      if (baseline) {
        await expect(page.getByRole("dialog", { name: "Share your pull" }).locator(".pack-pull-preview-image img")).toBeVisible();
        expect(await page.locator("html").getAttribute("data-card-image-exports")).toBe("1");
        await capture(page, "before-share-360");
        await link.tap();
        await expect(page).toHaveURL(new RegExp("channel=afl&shareCard=" + card.id));
        await expect(page.getByRole("button", { name: `Selected ${expectedProductName} card ×` })).toBeVisible();
        await capture(page, "before-direct-to-room-360");
        return;
      }
      const isEvidence = sport === "afl" && tierIndex === 0;
      expect(await page.locator("html").getAttribute("data-card-image-exports")).toBeNull();
      if (isEvidence) await capture(page, "after-share-360");
      await expect(link).toHaveAttribute("href", new RegExp("rooms=1&shareCard=" + card.id + "&sport=" + sport + "&shareIntent=[a-f0-9-]{36}$"));
      await link.tap();
      const rooms = page.getByRole("navigation", { name: "Lounge channels" });
      await expect(rooms.getByRole("link")).toHaveCount(2);
      if (isEvidence) await capture(page, "after-choose-lounge-360");
      const resume = page.getByRole("link", { name: "Continue sharing your card" });
      if (isEvidence) {
        // An expired session may return to the plain Lounge URL after reauthentication.
        await page.goto("https://fixture.invalid/fantasy/social");
        await expect(resume).toBeVisible();
        expect(sends).toBe(0);
        await resume.tap();
        await expect(rooms.getByRole("link")).toHaveCount(2);
      }
      const target = tierIndex % 2 ? "main" : sport;
      await rooms.locator('[data-room="' + target + '"]').tap();
      const post = page.getByRole("button", { name: "Post card", exact: true });
      await expect(post).toBeVisible();
      await expect(page.locator('input[type="file"]')).toHaveCount(0);
      if (isEvidence) await capture(page, "after-post-draft-360");
      if (isEvidence) {
        // A new tab shares device storage but starts with empty session storage.
        const reopened = await page.context().newPage();
        await reopened.goto("https://fixture.invalid/fantasy/social");
        const recovered = reopened.getByRole("link", { name: "Continue sharing your card" });
        await expect(recovered).toHaveAttribute("href", new URL(page.url()).pathname + new URL(page.url()).search);
        await recovered.click();
        await expect(reopened.getByRole("button", { name: "Post card" })).toBeVisible();
        expect(sends).toBe(0);
        const requestId = new URL(page.url()).searchParams.get("shareIntent")!;
        const storeKey = "docked:lounge:share-draft:v2:" + requestId;
        const stored = await page.evaluate(key => localStorage.getItem(key), storeKey);
        expect(stored).toBeTruthy();
        let release!: () => void;
        const ready = new Promise<void>(resolve => { release = resolve; });
        overlap = { intent: requestId, arrivals: 0, ready, release };
        await Promise.all([page, reopened].map(tab =>
          tab.getByRole("button", { name: "Post card", exact: true }).tap(),
        ));
        await expect.poll(() => overlap?.arrivals).toBe(2);
        overlap = undefined;
        await expect.poll(() => sent.has(requestId)).toBe(true);
        expect(sends).toBe(1);

        // A browser that lost the successful response can still have its original draft.
        await reopened.evaluate(([key, raw]) => localStorage.setItem(key, raw), [storeKey, stored!]);
        await reopened.goto("https://fixture.invalid/fantasy/social");
        await expect.poll(() => reopened.evaluate(key => localStorage.getItem(key), storeKey)).toBeNull();
        await expect(recovered).toHaveCount(0);

        // An outstanding draft whose copy has left this member's inventory also expires on recheck.
        const otherIntent = "2380c2a9-3cab-4da4-b2bd-769b21ca78c0";
        const otherKey = "docked:lounge:share-draft:v2:" + otherIntent;
        const departed = { ...JSON.parse(stored!), id: "4c335fa5-a8ed-4585-b593-579025a4ae46" };
        await reopened.evaluate(([key, raw]) => localStorage.setItem(key, raw), [otherKey, JSON.stringify(departed)]);
        await reopened.reload();
        await expect.poll(() => reopened.evaluate(key => localStorage.getItem(key), otherKey)).toBeNull();
        await expect(recovered).toHaveCount(0);
        expect(sends).toBe(1);
        await reopened.close();
      } else await post.tap();
      const shared = page.getByRole("button", { name: "Open shared " + card.name });
      await expect(shared).toContainText(tier.replaceAll("_", " "));
      await expect(shared.locator(".player-jersey")).toBeVisible();
      await expect(page).not.toHaveURL(/shareCard/);
      if (isEvidence) await capture(page, "after-posted-card-360");
      await expect(post).toHaveCount(0);
      expect(sends).toBe(tierIndex + 1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (isEvidence) {
        await page.goto("https://fixture.invalid/fantasy/social");
        await expect(rooms.getByRole("link")).toHaveCount(4);
        await expect(resume).toHaveCount(0);
        await page.goto("https://fixture.invalid/fantasy/cards?sport=afl");
        await page.getByRole("button", { name: "View " + card.name + " card details" }).tap();
        await page.getByRole("button", { name: "Share " + card.name }).tap();
        await page.getByRole("button", { name: "Share or save image" }).tap();
        const preview = page.getByRole("dialog", { name: "Share your pull" });
        await expect(preview.getByRole("button", { name: "Save Image" })).toBeEnabled();
        await preview.getByRole("button", { name: "Close panel" }).tap();
        await expect(page.getByRole("link", { name: "Share to Locker Room" })).toBeVisible();
        await page.getByRole("link", { name: "Share to Locker Room" }).tap();
        await page.goto("https://fixture.invalid/fantasy/social?otherAccount");
        await expect(rooms.getByRole("link")).toHaveCount(4);
        await expect(resume).toHaveCount(0);
        await page.goto("https://fixture.invalid/fantasy/social");
        await expect(rooms.getByRole("link")).toHaveCount(4);
        await expect(resume).toHaveCount(0);
        expect(sends).toBe(1);
      }
    }
    expect([...new Set(opened)].sort()).toEqual(["/fantasy/cards", "/fantasy/social"]);
  });
}
