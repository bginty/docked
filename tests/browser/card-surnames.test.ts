import { test, expect, type Locator, type Page } from "@playwright/test";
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

test("compact collection paints surnames even without background effects", async ({ page }, info) => {
  await page.route("https://fixture.invalid/**", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body class="fantasy-mode"><div id="root"></div>',
  }));
  await page.goto("https://fixture.invalid/fantasy/cards");
  const layout = await readFile("src/app/layout.tsx", "utf8");
  for (const match of layout.matchAll(/import "\.\/([^"\n]+\.css)"/g)) {
    await page.addStyleTag({ content: await readFile("src/app/" + match[1], "utf8") });
  }
  await page.addStyleTag({ content: ".collectible-family { background-image: none !important; text-shadow: none !important; }" });
  await page.addScriptTag({ content: await bundleCommunityFixture("tests/fixtures/card-surnames.tsx") });
  const surnames = page.locator(".collectible-family");
  await expect(surnames).toHaveText(["Example", "Ellis-Jones", "McBride"]);
  for (const name of await surnames.all()) {
    await expect(name).not.toHaveCSS("-webkit-text-fill-color", "rgba(0, 0, 0, 0)");
    expect(await hasVisibleInk(page, name)).toBe(true);
  }
  await info.attach("Compact collection", { body: await page.locator(".owned-grid").screenshot(), contentType: "image/png" });
});
