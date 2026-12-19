import { expect, test, type Page } from "@playwright/test";
import { readFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import { australian2027Lineup } from "../../src/core/approved-australian-rules";
import { previewPackReceipt } from "../../src/components/pack-opening-preview";

const sheets = [
  ...readFileSync("src/app/layout.tsx", "utf8").matchAll(
    /import "\.\/([^"]+\.css)"/g,
  ),
].map(([, file]) => "src/app/" + file);
const css = [
  ...sheets,
  "src/app/test-wallet.css",
  "src/components/member-pack-shop.css",
]
  .map((name) => readFileSync(name, "utf8"))
  .join("\n");

async function mount(page: Page, sport: "afl" | "nfl" | "nrl", shop: boolean) {
  const member = randomUUID();
  const script = await bundleCommunityFixture(
    shop
      ? "tests/fixtures/commercial-purchase-recovery.tsx"
      : "tests/fixtures/afl-midfield.tsx",
  );
  const cards = [
    "CORE",
    "LEGENDARY",
    "LEGENDARY",
    "ULTRA_RARE",
    "RARE",
    "RARE",
    "CORE",
  ].map((tier, i) => ({
    id: randomUUID(),
    player_id: randomUUID(),
    tier,
    sport,
    serial: 1,
    team: ["Richmond", "Collingwood", "Carlton", "North Melbourne"][i % 4],
    position: "MID",
    status: "active",
    listed: false,
    name: [
      "Patrick Kelly",
      "Ned Lane",
      "Adam Ryan",
      "Harry Smith",
      "Jye Booth",
      "Jasper Ward",
      "Connor Orr",
    ][i],
  }));
  const selections = cards.map((c, i) => ({
    slot: "MID" + (i + 1),
    card: c.id,
  }));
  const configuration = australian2027Lineup("afl");
  if (!shop) {
    for (const { id: slot, positions } of configuration.slots) {
      if (slot.startsWith("MID") || slot.endsWith("5")) continue;
      const i = cards.length;
      const card = {
        ...cards[i % 7],
        id: randomUUID(),
        player_id: randomUUID(),
        name: i % 2 ? "Ash Lee" : "Marcus Herbert",
        position: positions[0],
      };
      cards.push(card);
      selections.push({ slot, card: card.id });
    }
  }
  const packs = ["STANDARD", "CORE", "STANDARD", "PREMIUM"].map((type, i) => ({
    id: randomUUID(),
    sport,
    name: [
      "Standard 9 Pack",
      "Core 9 Pack",
      "Standard 9 Pack",
      "Premium 1 Pack",
    ][i],
    type,
    cardCount: i === 3 ? 1 : 9,
    paidCredits: 0,
    status: i < 2 ? "SEALED" : "OPENED",
    purchasedAt: new Date(Date.UTC(2026, 10, 26 - i)).toISOString(),
    ...(i < 2
      ? {}
      : {
          receipt: previewPackReceipt(sport),
          award: { reason: "PROMOTION", id: "sample-only" },
        }),
  }));
  await page.addInitScript(
    (id) => Object.assign(window, { fixtureMember: id }),
    member,
  );
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET") return route.abort();
    if (url.pathname === "/api/personal-team")
      return route.fulfill({
        json: { configuration, cards, revision: 1, selections },
      });
    if (url.pathname === "/api/store/google/commercial")
      return route.fulfill({
        json: {
          member,
          environment: "commercial",
          economyEnabled: true,
          wallet: { spendable: 0 },
          products: [],
          history: [],
          next: null,
          packs,
        },
      });
    if (url.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
    if (url.pathname === "/fantasy/cards" || url.pathname === "/fantasy/play")
      return route.fulfill({
        contentType: "text/html",
        body:
          '<!doctype html><html lang="en" data-appearance="dark"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
          css +
          '</style><body><div class="community-shell" data-customer-ui data-sport-tone="' +
          sport +
          // AppShell reserves its first grid column for the sidebar above 760px.
          '"><aside class="app-sidebar" aria-hidden="true"></aside><div class="app-workspace">' +
          '<main id="fixture-root" class="app-content"></main></div></div><script>' +
          script.replaceAll("</script", "<\\/script") +
          "</script></body></html>",
      });
    if (
      /^\/(brand|images|sports|fonts|fantasy)\//.test(url.pathname) &&
      existsSync("public" + url.pathname)
    )
      return route.fulfill({ path: "public" + url.pathname });
    return route.fulfill({ status: 404, body: "" });
  });
  await page.goto(
    "https://fixture.invalid/fantasy/" +
      (shop ? "cards?tab=packs&packs=mine&sport=" + sport : "play?sport=afl"),
  );
}

test.use({ deviceScaleFactor: 2 });
test("AFL field and list align all 22 slots, including MID1 Core, wrapped badges and empty players", async ({
  page,
}, info) => {
  await mount(page, "afl", false);
  const formation = page.locator(".compact-sport-formation");
  await expect(formation.locator(".team-marker")).toHaveCount(22);
  await expect(
    formation.locator('[data-group="MID"] .marker-rarity').first(),
  ).toContainText("Core");
  const mid1 = formation.getByRole("button", { name: "MID1: Patrick Kelly" });
  await expect(mid1.locator("strong > span")).toHaveText(["Patrick", "Kelly"]);
  const groups = [
    ["BACK", 3],
    ["MID", 4],
    ["RUCK", 2],
    ["FWD", 3],
  ] as const;
  for (const list of [false, true]) {
    if (list) await page.getByRole("button", { name: "List view" }).click();
    const area = list ? page.locator(".compact-sport-list") : formation;
    await expect(area.locator(".team-marker")).toHaveCount(22);
    if (list)
      await expect(area.locator(".sport-slot-label:visible")).toHaveCount(22);
    for (const width of [320, 360, 390, 412, 768, 375]) {
      await page.setViewportSize({ width, height: 870 });
      await page.evaluate((large) => {
        document.documentElement.dataset.appearance = large ? "light" : "dark";
        document.documentElement.style.fontSize = large ? "125%" : "";
      }, width === 375);
      let firstLeft: number | undefined;
      let firstWidth: number | undefined;
      for (const [label, cols] of groups) {
        const columns = list ? 2 : cols;
        const bounds = await area
          .locator('[data-group="' + label + '"] .team-marker')
          .evaluateAll((els) =>
            els.map((el) => {
              const r = el.getBoundingClientRect();
              return {
                top: r.top,
                left: r.left,
                height: r.height,
                width: r.width,
                overflow: Math.max(
                  el.scrollHeight - el.clientHeight,
                  el.scrollWidth - el.clientWidth,
                ),
                badge: el
                  .querySelector(".marker-rarity")
                  ?.getBoundingClientRect().top,
                replace: el
                  .querySelector(".team-replace-label")
                  ?.getBoundingClientRect().bottom,
              };
            }),
          );
        const context = JSON.stringify({ list, label, width, bounds });
        expect(bounds.length, context).toBeGreaterThan(0);
        firstLeft ??= bounds[0].left;
        firstWidth ??= bounds[0].width;
        for (const [i, b] of bounds.entries()) {
          const first = bounds[i - (i % columns)];
          expect(Math.abs(b.height - bounds[0].height), context).toBeLessThan(
            1,
          );
          expect(Math.abs(b.top - first.top), context).toBeLessThan(1);
          expect(
            Math.abs(b.left - bounds[i % columns].left),
            context,
          ).toBeLessThan(1);
          expect(b.overflow, context).toBeLessThanOrEqual(1);
          if (b.badge && first.badge)
            expect(Math.abs(b.badge - first.badge), context).toBeLessThan(1);
          if (b.replace && first.replace)
            expect(Math.abs(b.replace - first.replace), context).toBeLessThan(
              1,
            );
          if (list) {
            expect(Math.abs(b.width - firstWidth), context).toBeLessThan(1);
            if (i % 2 === 0)
              expect(Math.abs(b.left - firstLeft), context).toBeLessThan(1);
          }
        }
      }
      if (width === 390)
        await area.screenshot({
          path: info.outputPath(list ? "afl-list.png" : "afl-field.png"),
        });
    }
  }
});

for (const sport of ["afl", "nfl", "nrl"] as const)
  test(
    sport + " mixed foil heights and themed replay",
    async ({ page }, info) => {
      await page.setViewportSize({ width: 390, height: 850 });
      await mount(page, sport, true);
      const open = page.locator(".sealed-pack-tile button");
      await expect(open).toHaveCount(2);
      await expect(open).toHaveText(["Open", "Open"]);
      const core = page.locator(".sealed-pack-tile .foil-pack-core img");
      await expect(core).toHaveCSS("filter", /grayscale/);
      const gradient = await open
        .first()
        .evaluate((b) => getComputedStyle(b).backgroundImage);
      expect(gradient).toContain("linear-gradient");
      for (const width of [320, 360, 390, 412, 768]) {
        await page.setViewportSize({ width, height: 850 });
        const boxes = await open.evaluateAll((buttons) =>
          buttons.map((b) => b.getBoundingClientRect().toJSON()),
        );
        if (boxes[0].x !== boxes[1].x)
          expect(Math.abs(boxes[0].y - boxes[1].y)).toBeLessThan(1);
        for (const b of boxes) {
          expect(b.height).toBeGreaterThanOrEqual(44);
          expect(b.height).toBe(boxes[0].height);
          expect(b.right).toBeLessThanOrEqual(width + 1);
        }
        if (width === 390)
          await page
            .locator(".pack-library")
            .screenshot({ path: info.outputPath(sport + "-mine.png") });
      }
      await page.setViewportSize({ width: 390, height: 850 });
      await page.getByRole("button", { name: "History", exact: true }).click();
      const replay = page.getByRole("button", {
        name: "Replay – same cards",
        exact: true,
      });
      await expect(replay).toHaveCount(2);
      await expect(replay.first()).toHaveCSS("background-image", gradient);
      await page
        .locator(".pack-history-row")
        .filter({ has: replay })
        .first()
        .screenshot({ path: info.outputPath(sport + "-history.png") });
      await page.evaluate(() => {
        document.documentElement.dataset.appearance = "light";
        document.documentElement.style.fontSize = "125%";
      });
      await expect(replay.last()).toBeVisible();
      await expect(replay.last()).toHaveCSS(
        "background-image",
        /linear-gradient/,
      );
      expect(
        await page
          .locator(".pack-library")
          .evaluate((e) => e.scrollWidth - e.clientWidth),
      ).toBeLessThanOrEqual(1);
    },
  );
