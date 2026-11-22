import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFile, mkdir } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import { previewPackReceipt } from "../../src/components/pack-opening-preview";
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
    content: css.join("\n") + "\nhtml{font-size:200%}body{margin:0}",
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
  const collision = await face.evaluate((el) => {
    const bounds = (s: string) => el.querySelector(s)!.getBoundingClientRect();
    const name = bounds(".collectible-name"),
      city = bounds(".collectible-city"),
      edition = bounds(".collectible-edition");
    return {
      nameBottom: name.bottom,
      cityTop: city.top,
      cityBottom: city.bottom,
      editionTop: edition.top,
    };
  });
  expect(collision.nameBottom).toBeLessThanOrEqual(collision.cityTop + 2);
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
        await tag.evaluate((e) => e.remove());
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
        (
          window as Window & { showLounge: (c: string, v: string) => void }
        ).showLounge(c, v);
      },
      [channel, viewer],
    );
    await expect(
      page.getByRole("link", {
        name: channel === "main" ? "Main Lounge" : channel.toUpperCase(),
      }),
    ).toHaveAttribute("aria-current", "page");
  }
  for (const channel of ["afl", "nfl", "nrl", "afl", "nfl", "nrl"]) {
    await show(channel);
    await expect(box).toHaveValue("");
    expect(
      await page.evaluate(
        () => (window as Window & { streams: number }).streams,
      ),
    ).toBe(1);
  }
  await show("main");
  await expect(box).toHaveValue("main only");
  actor = "member-b";
  await show("main", actor);
  await expect(box).toHaveValue("");
  expect(
    await page.evaluate(() => (window as Window & { streams: number }).streams),
  ).toBe(1);
});
