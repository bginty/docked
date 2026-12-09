import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile, mkdir } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import { previewPackReceipt } from "../../src/components/pack-opening-preview";
declare global {
  interface Window {
    showLounge(c: string, v: string): void;
    streams: number;
  }
}
test("large-text shared card, channel drafts, viewer change and live subscription cleanup", async ({
  page,
}) => {
  test.setTimeout(120000);
  const bundle = await bundleCommunityFixture(
    "tests/fixtures/lounge-session-switch.tsx",
  );
  const card = {
    ...previewPackReceipt("afl").cards[0],
    name: "Jordan Montgomery-Wetherington",
    tier: "LEGENDARY",
    serial: 1,
    max_supply: 50,
  };
  const identifier = "01000000-0000-4000-8000-000000000001";
  let actor = "member-a";
  await page.addInitScript(() => {
    let streams = 0;
    class Feed {
      onmessage: ((x: { data: string }) => void) | null = null;
      closed = false;
      constructor() {
        streams++;
        Object.assign(window, { streams });
        setTimeout(() => {
          if (!this.closed) this.onmessage?.({ data: "ready" });
        }, 10);
      }
      close() {
        if (!this.closed) {
          this.closed = true;
          streams--;
          Object.assign(window, { streams });
        }
      }
    }
    Object.assign(window, { EventSource: Feed });
  });
  const layout = await readFile("src/app/layout.tsx", "utf8");
  const styles = [...layout.matchAll(/import "\.\/([^"\n]+\.css)"/g)].map(
    (m) => "src/app/" + m[1],
  );
  const css = await Promise.all(
    [...styles, "src/components/locker-room.module.css"].map((f) =>
      readFile(f, "utf8"),
    ),
  );
  await page.route("https://fixture.invalid/**", async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === "/api/locker-room") {
      if (r.request().method() === "POST")
        return r.fulfill({ json: { ok: true } });
      return r.fulfill({
        json: {
          viewer: actor,
          messages: [
            {
              id: identifier,
              profileId: "other",
              announcement: true,
              channel: u.searchParams.get("channel"),
              created: "2026-11-22T06:00:00Z",
              displayName: "Docked member",
              body: "A member revealed a Legendary card.",
              card,
              reactions: [],
              replyTo: null,
            },
          ],
          more: false,
          warning: null,
          preferences: {
            guidelines: "locker-room-v1",
            announcement: "anonymous",
            replies: false,
            rare_pulls: false,
            community: false,
          },
          unread: [],
        },
      });
    }
    if (/^\/(brand|images|fonts)\//.test(u.pathname)) {
      const p = resolve("public", "." + u.pathname);
      if (!p.startsWith(resolve("public") + sep)) return r.abort();
      try {
        return await r.fulfill({
          body: await readFile(p),
          contentType: p.endsWith(".svg")
            ? "image/svg+xml"
            : p.endsWith(".woff2")
              ? "font/woff2"
              : "image/webp",
        });
      } catch {
        return r.fulfill({ status: 404 });
      }
    }
    return r.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html lang="en"><head><title>Docked Lounge fixture</title><meta name="viewport" content="width=device-width,initial-scale=1"></head><body class="fantasy-mode"><div id="fixture-root"></div></body></html>',
    });
  });
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("https://fixture.invalid/fantasy/social");
  await page.addStyleTag({
    content: css.join("\n").replace(/:global\(([^)]+)\)/g, "$1") + "\nhtml{font-size:200%}body{margin:0}",
  });
  await page.addScriptTag({ content: bundle });
  const share = page.getByRole("button", { name: "Open shared " + card.name });
  await expect(share).toBeVisible();
  await expect(share).toContainText("LEGENDARY");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const face = share.locator(".collectible-face");
  async function expectClearLabels() {
    const gaps = await face.evaluate((el) => {
      function textBounds(selector: string) {
        const range = document.createRange();
        range.selectNodeContents(el.querySelector(selector)!);
        return range.getBoundingClientRect();
      }
      const first = textBounds(".collectible-given");
      const surname = textBounds(".collectible-family");
      const team = textBounds(".collectible-city");
      const serial = textBounds(".collectible-serial");
      const jersey = el.querySelector(".player-jersey")!.getBoundingClientRect();
      const rarity = textBounds(".rarity-badge-name");
      return {
        jerseyToName: first.top - jersey.bottom,
        rarityToName: first.top - rarity.bottom,
        firstToSurname: surname.top - first.bottom,
        surnameToTeam: team.top - surname.bottom,
        teamToSerial: serial.top - team.bottom,
        frameClearance: el.getBoundingClientRect().bottom - serial.bottom,
      };
    });
    for (const [label, gap] of Object.entries(gaps)) {
      expect(gap, label).toBeGreaterThanOrEqual(0);
    }
  }
  await expectClearLabels();
  // Android WebView renders an 8px serial on the compact Lounge card.
  // Exercise that actual text metric as well as the large-text view above.
  const nativeText = await page.addStyleTag({
    content: "html{font-size:100%}.card .collectible-serial{font-size:8px}",
  });
  await expectClearLabels();
  await nativeText.evaluate((tag) => tag.parentNode?.removeChild(tag));
  const snapshot = process.env.DOCKED_VISUAL_EVIDENCE;
  if (snapshot) {
    await mkdir(snapshot, { recursive: true });
    await share.scrollIntoViewIfNeeded();
    await page
      .addStyleTag({
        content:
          ".timeline{max-height:none!important;overflow:visible!important}",
      })
      .then(async (tag) => {
        await share.screenshot({
          path: snapshot + "/lounge-card-detail-320.png",
        });
        await tag.evaluate((e) => e.parentNode?.removeChild(e));
      });
    await page.screenshot({
      path: snapshot + "/lounge-shared-card-320-200.png",
      fullPage: true,
    });
  }
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  console.log(
    "LOUNGE_AXE",
    JSON.stringify(
      axe.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        nodes: v.nodes.length,
      })),
    ),
  );
  expect(axe.violations.filter((v) => v.impact === "critical")).toHaveLength(0);
  await share.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const box = page.getByRole("textbox");
  await box.fill("main only");
  async function show(channel: string, viewer = actor) {
    await page.evaluate(
      ([c, v]) => {
        window.showLounge(c, v);
      },
      [channel, viewer],
    );
    const names: Record<string,string> = { main:"Main Lounge", afl:"Aussie Rules", nfl:"American Football", nrl:"Rugby League" };
    await expect(page.getByRole("heading", {name:names[channel],exact:true})).toBeVisible();
  }
  for (const channel of ["afl", "nfl", "nrl", "afl", "nfl", "nrl"]) {
    await show(channel);
    await expect(box).toHaveValue("");
    expect(await page.evaluate(() => window.streams)).toBe(1);
  }
  await show("main");
  await expect(box).toHaveValue("main only");
  actor = "member-b";
  await show("main", actor);
  await expect(box).toHaveValue("");
  expect(await page.evaluate(() => window.streams)).toBe(1);
});
