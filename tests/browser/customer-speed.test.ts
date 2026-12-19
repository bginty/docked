import { expect, test, type Page } from "@playwright/test";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import { approvedAustralianLineup } from "../../src/core/approved-australian-rules";

let script: string;
test.beforeAll(async () => {
  script = await bundleCommunityFixture("tests/fixtures/customer-speed.tsx");
});
async function mount(page: Page, screen: string) {
  await page.route("https://speed.invalid/?*", route => route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }));
  await page.goto("https://speed.invalid/?screen=" + screen);
  await page.addScriptTag({ content: script });
}

test("typing a draft leaves displayed message timestamps alone", async ({ page }) => {
  const sent = "2026-12-11T07:00:00Z";
  const messages = Array.from({ length: 40 }, (_, i) => ({ id: String(i), body: "Message " + i, sent, mine: false, seen: true }));
  await page.route("**/api/locker-room?*", route => route.fulfill({ json: {
    viewer: "member", peer: { id: "peer", handle: "peer" }, canSend: true, agreed: true, messages,
  } }));
  await mount(page, "chat");
  await expect(page.getByRole("log")).toContainText("Message 39");
  const box = page.getByRole("textbox", { name: "Message", exact: true });
  await box.focus();
  await page.evaluate(sent => {
    const target = Date.parse(sent);
    const original = Date.prototype.toLocaleString;
    document.body.dataset.formats = "0";
    Date.prototype.toLocaleString = function (this: Date, ...args: Parameters<typeof original>) {
      if (+this === target) document.body.dataset.formats = String(Number(document.body.dataset.formats) + 1);
      return original.apply(this, args);
    };
  }, sent);
  await box.pressSequentially("fantasy team");
  await expect(box).toHaveValue("fantasy team");
  expect(Number(await page.locator("body").getAttribute("data-formats"))).toBe(0);
});

test("a collection poll respects a pending read and an ownership change supersedes it", async ({ page }) => {
  const start = new Date("2026-12-11T00:00:00Z");
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(+start + 1000));
  let reads = 0;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/fantasy/collection?*", async route => {
    const index = ++reads;
    if (index === 2) await pending;
    await route.fulfill({ status: index >= 3 ? 403 : 200, json: index >= 3 ? { error: "Access denied" } : {
      member: "member", sport: "nfl", total: 0, filtered: 0, counts: {}, cards: [], teams: [], positions: [],
    } });
  });
  await mount(page, "cards");
  await expect(page.getByText("0 owned cards")).toBeVisible();
  await page.clock.runFor(29_000);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.clock.runFor(150);
  await expect.poll(() => reads).toBe(2);
  await page.clock.runFor(1_000);
  // A real ownership event must still interrupt the slow request, even after a polling tick.
  await page.evaluate(() => window.dispatchEvent(new Event("docked-market-changed")));
  await page.clock.runFor(150);
  await expect(page.getByText("Access denied")).toBeVisible();
  release();
  await expect(page.getByText("0 owned cards")).toHaveCount(0);
  expect(reads).toBe(3);
});

test("a freshly loaded public leaderboard refreshes on schedule and on return", async ({ page }) => {
  await page.clock.install();
  let reads = 0;
  await page.route("**/api/public-gameplay?*", route => {
    reads++;
    // Keep round 1 current. Final results select the next upcoming round.
    const row = { key: "member", name: "Tester " + reads, isMe: true, rank: 1, centipoints: 1200, status: "provisional", lineup: null };
    return route.fulfill({ json: { participants: [], rounds: [{ competitionId: "one", label: "Round one", season: "2027",
      week: 1, sport: "afl", mode: "SALARY_CAP", series: "main", finalised: false, visible: true, rows: [row] }] } });
  });
  await mount(page, "results");
  const board = page.getByRole("region", { name: "Aussie Rules leaderboard" });
  await expect(board).toContainText("Tester 1");
  expect(reads).toBe(1);
  await page.clock.fastForward(30_100);
  await expect(board).toContainText("Tester 2");
  expect(reads).toBe(2);
  await page.evaluate(() => window.dispatchEvent(new Event("docked-app-resume")));
  await expect(board).toContainText("Tester 3");
  expect(reads).toBe(3);
  await board.getByRole("button", { name: "Refresh scores" }).click();
  await expect(board).toContainText("Tester 4");
  expect(reads).toBe(4);
});

test("switching field views avoids rescanning a large collection for empty positions", async ({ page }) => {
  await page.addInitScript(() => {
    const original = Response.prototype.json;
    Response.prototype.json = async function () {
      const data = await original.call(this);
      if (this.headers.has("x-fixture-inventory")) {
        document.body.dataset.instrumented = String(data.cards.length);
        for (const card of data.cards) {
          const id = card.id;
          Object.defineProperty(card, "id", { get() {
            document.body.dataset.lookups = String(Number(document.body.dataset.lookups ?? 0) + 1);
            return id;
          } });
        }
      }
      return data;
    };
  });
  const cards = Array.from({ length: 1000 }, (_, i) => ({ id: "card" + i, player_id: "player" + i, name: "Player " + i, position: "DEF", tier: "CORE", status: "active" }));
  await page.route("**/api/personal-team?*", route => route.fulfill({ headers: { "x-fixture-inventory": "yes" }, json: {
    cards, configuration: approvedAustralianLineup("afl"), selections: [], revision: 1,
  } }));
  await mount(page, "team");
  const toggle = page.getByRole("button", { name: "List view" });
  await expect(toggle).toBeVisible();
  await expect(page.locator("body")).toHaveAttribute("data-instrumented", "1000");
  await page.evaluate(() => { document.body.dataset.lookups = "0"; });
  await toggle.click();
  await expect(page.getByRole("button", { name: "Field view" })).toBeVisible();
  expect(Number(await page.locator("body").getAttribute("data-lookups"))).toBe(0);
});
