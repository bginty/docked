// Synthetic component profile. Browser rendering is real; Auth, SQL and network are fixtures.
import { chromium } from "playwright";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { bundleCommunityFixture } from "../tests/fixtures/bundle-community";
import assert from "node:assert/strict";
async function main() {
  const out = process.argv[2];
  assert(out && /^private-data\/[a-z0-9-]+$/.test(out));
  await mkdir(out, { recursive: true });
  const js = await bundleCommunityFixture("tests/fixtures/locker-room.tsx");
  const css = await readFile("src/components/locker-room.module.css", "utf8");
  const browser = await chromium.launch({ channel: "msedge" });
  const results = [];
  try {
    for (const [width, height, scale] of [
      [320, 720, 1],
      [360, 760, 1],
      [390, 844, 1],
      [412, 915, 1],
      [768, 1024, 1],
      [1440, 900, 1],
      [844, 390, 1],
      [320, 720, 2],
    ]) {
      const page = await browser.newPage({
        viewport: { width, height },
        reducedMotion: "reduce",
      });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      const samples = { history: 0, unread: 0, seen: 0 };
      const messages = Array.from({ length: 20 }, (_, i) => ({
        id: "01000000-0000-4000-8000-" + String(i + 1).padStart(12, "0"),
        announcement: false,
        channel: "main",
        displayName:
          i === 19 ? "ClubhouseMemberWithALongDisplayName" : "Member",
        profileId: "sample",
        created: "2026-11-22T08:45:00Z",
        body:
          i === 19
            ? "That final quarter! 🔥"
            : "Who are you picking this week?",
        replyTo: null,
        card: null,
        reactions: i === 19 ? [{ emoji: "🔥", total: 12, mine: false }] : [],
      }));
      await page.addInitScript(() => {
        (window as any).EventSource = class {
          onmessage: any;
          onerror: any;
          constructor() {
            (window as any).emit = (data: string) => this.onmessage?.({ data });
            setTimeout(() => (window as any).emit("ready"), 80);
          }
          close() {}
        };
      });
      await page.route("https://fixture.invalid/**", async (route) => {
        const u = new URL(route.request().url());
        if (u.pathname === "/api/locker-room") {
          await new Promise((r) => setTimeout(r, 80));
          if (route.request().method() === "POST") {
            samples.seen++;
            return route.fulfill({ json: { ok: true } });
          }
          if (u.searchParams.get("scope") === "unread") {
            samples.unread++;
            return route.fulfill({ json: { unread: ["afl"] } });
          }
          samples.history++;
          return route.fulfill({
            json: {
              viewer: "fixture",
              messages,
              more: false,
              warning: null,
              unread: ["afl"],
              preferences: {
                guidelines: "locker-room-v1",
                announcement: "anonymous",
                replies: false,
                rare_pulls: false,
                community: false,
              },
            },
          });
        }
        return route.fulfill({
          contentType: "text/html",
          body:
            '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html{font-size:' +
            scale +
            'em}body{margin:0;background:#080e19;color:#edf4ff;font:1rem system-ui}</style><div id="fixture-root"></div></html>',
        });
      });
      await page.goto("https://fixture.invalid/fantasy/social");
      await page.addStyleTag({ content: css });
      const start = performance.now();
      await page.addScriptTag({ content: js });
      await page.locator("article").last().waitFor();
      const loaded = Math.round(performance.now() - start);
      const times = [];
      for (let i = 0; i < 5; i++) {
        const t = performance.now();
        await page
          .getByRole("textbox")
          .fill("Great pull " + "🔥".repeat(i + 1));
        times.push(Math.round(performance.now() - t));
      }
      await page.getByRole("textbox").fill("");
      const base = samples.history;
      for (let n = 0; n < 3; n++) {
        await page.evaluate(() => (window as any).emit("unread"));
        await page.waitForTimeout(410);
      }
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      );
      await page.screenshot({
        path: out + "/" + width + "-" + height + "-" + scale + ".png",
        fullPage: true,
      });
      results.push({
        width,
        height,
        textScale: scale,
        firstMessagesMs: loaded,
        typingMs: times,
        historyReadsForThreeUnread: samples.history - base,
        unreadReads: samples.unread,
        overflow,
      });
      await page.close();
    }
    await writeFile(
      out + "/results.json",
      JSON.stringify(
        {
          browser: browser.version(),
          conditions:
            "Edge headless, 4x CPU, 80ms synthetic API delay; one cold component mount per viewport, five edits",
          results,
        },
        null,
        2,
      ),
    );
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
