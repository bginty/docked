import { test, expect, type Locator, type Page } from "@playwright/test";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

async function hasVisibleInk(page: Page, name: Locator) {
  await expect(name).toBeVisible();
  const box = await name.boundingBox();
  if (!box) throw new Error("Missing surname box");
  const clip = {
    x: Math.ceil(box.x),
    y: Math.ceil(box.y),
    width: Math.floor(box.width) - 1,
    height: Math.floor(box.height) - 1,
  };
  const withName = await page.screenshot({ clip });
  await name.evaluate(el => { el.style.visibility = "hidden"; });
  try {
    const withoutName = await page.screenshot({ clip });
    return !withName.equals(withoutName);
  } finally {
    await name.evaluate(el => { el.style.removeProperty("visibility"); });
  }
}

test("compact collection centres full surnames and paints the Docked bold font", async ({ page }, info) => {
  await page.route("https://fixture.invalid/**", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body class="fantasy-mode"><div id="root"></div>',
  }));
  await page.route("https://fixture.invalid/brand/fonts/*", route => {
    const filename = path.basename(new URL(route.request().url()).pathname);
    return route.fulfill({ path: path.join("public", "brand", "fonts", filename) });
  });
  await page.goto("https://fixture.invalid/fantasy/cards");
  const layout = await readFile("src/app/layout.tsx", "utf8");
  for (const match of layout.matchAll(/import "\.\/([^"\n]+\.css)"/g)) {
    await page.addStyleTag({ content: await readFile("src/app/" + match[1], "utf8") });
  }
  await page.addStyleTag({ content: ".collectible-family { background-image: none !important; text-shadow: none !important; }" });
  await page.addScriptTag({ content: await bundleCommunityFixture("tests/fixtures/card-surnames.tsx") });
  const surnames = page.locator(".collectible-family");
  await expect(surnames).toHaveText(["West", "Ellis-Jones", "Whitlock", "Morrison", "Montgomery-Wetherington", "McBride"]);
  const ink = await page.evaluate(async () => {
    await document.fonts.ready;
    const sample = "WHITLOCK";
    const counts = [];
    for (const weight of [400, 800]) {
      const font = weight + " 32px Sora";
      const faces = await document.fonts.load(font, sample);
      if (!faces.length) throw Error("Docked font missing at weight " + weight);
      const canvas = document.createElement("canvas");
      canvas.width = 250;
      canvas.height = 60;
      const ctx = canvas.getContext("2d")!;
      ctx.font = font;
      ctx.fillText(sample, 5, 45);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let coverage = 0;
      for (let i = 3; i < pixels.length; i += 4) coverage += pixels[i];
      counts.push(coverage);
    }
    return counts;
  });
  expect(ink[1]).toBeGreaterThan(ink[0] * 1.3);

  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    for (const name of await surnames.all()) {
      await name.scrollIntoViewIfNeeded();
      const aligned = await name.evaluate(el => {
        const label = el.parentElement!.getBoundingClientRect();
        const line = el.getBoundingClientRect();
        const text = document.createRange();
        text.selectNodeContents(el);
        return Math.abs(line.width - label.width) < 1 && Array.from(text.getClientRects()).every(rect =>
          Math.abs(rect.left + rect.right - label.left - label.right) < 3 &&
          rect.left >= label.left - 1 && rect.right <= label.right + 1
        );
      });
      expect(aligned, (await name.textContent()) + " at " + width + "px").toBe(true);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  for (const name of await surnames.all()) {
    await name.scrollIntoViewIfNeeded();
    await expect(name).not.toHaveCSS("-webkit-text-fill-color", "rgba(0, 0, 0, 0)");
    expect(await hasVisibleInk(page, name)).toBe(true);
  }
  await info.attach("Compact collection", { body: await page.locator(".owned-grid").screenshot(), contentType: "image/png" });

  // Model a mobile browser enforcing a minimum text size on narrow cards.
  await page.addStyleTag({ content: `
    .collectible-position[data-dual] { font-size: max(8px, 6.1cqi); }
    .fantasy-mode .collectible-top .rarity-badge { font-size: max(8px, 4.6cqi); }
  ` });
  const dual = page.locator(".collectible-position[data-dual]");
  await expect(dual).toHaveText(["RUC/FWD", "WFB/CTR"]);
  for (const width of [320, 360, 390, 412]) {
    await page.setViewportSize({ width, height: 844 });
    for (const position of await dual.all()) {
      const contained = await position.evaluate(el => {
        const header = el.parentElement!;
        const badge = header.querySelector(".rarity-badge")!.getBoundingClientRect();
        const label = header.querySelector(".rarity-badge-name")!.getBoundingClientRect();
        return badge.right <= header.getBoundingClientRect().right + 0.5 &&
          el.getBoundingClientRect().right < badge.left &&
          label.left >= badge.left && label.right <= badge.right;
      });
      expect(contained, "Dual-position badge at " + width + "px").toBe(true);
    }
  }
});
