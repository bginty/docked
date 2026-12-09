import { expect, test } from "@playwright/test";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

// A minimum font size on mobile can enlarge lettering independently of the wrapper.
test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 2,
  launchOptions: { args: ["--blink-settings=minimumFontSize=12"] } });

test("American Football stays centred on paid and free packs in the mobile shop", async ({ page }, testInfo) => {
  const fixture = await build({
    entryPoints: ["tests/fixtures/sport-name-layout.tsx"], bundle: true, packages: "external",
    platform: "node", format: "cjs", jsx: "automatic", write: false,
  });
  const markup = execFileSync(process.execPath, ["-"], { input: fixture.outputFiles[0].text, encoding: "utf8" });
  const styles = [...readFileSync("src/app/layout.tsx", "utf8").matchAll(/import "\.\/([^"]+\.css)"/g)]
    .map(([, file]) => readFileSync(path.join("src/app", file), "utf8")).join("\n");
  await page.route("https://packs.test/**", async route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.startsWith("/brand/")) {
      return route.fulfill({ path: path.join(process.cwd(), "public", pathname) }).catch(() => route.abort());
    }
    if (pathname !== "/") return route.abort();
    return route.fulfill({ contentType: "text/html", body: '<meta name="viewport" content="width=device-width, initial-scale=1"><style>' + styles + '</style>' + markup });
  });
  await page.goto("https://packs.test/");
  const shop = page.locator(".test-wallet .pack-shop");
  const bands = shop.locator(".foil-sport-name");
  await expect(bands).toHaveText(Array(8).fill("American Football"));
  for (const width of [320, 360, 384, 412, 768]) {
    await page.setViewportSize({ width, height: 915 });
    await shop.scrollIntoViewIfNeeded();
    for (const band of await bands.all()) {
      const measurements = await band.evaluate(node => {
        const range = document.createRange();
        range.selectNodeContents(node.querySelector(".foil-printed-name") ?? node);
        const text = range.getBoundingClientRect();
        const box = node.getBoundingClientRect();
        return {
          fits: text.width > 0 && text.top >= box.top - 1 && text.bottom <= box.bottom + 1 && text.left >= box.left + 1 && text.right <= box.right - 1,
          centreOffset: Math.abs((text.left + text.right - box.left - box.right) / 2),
        };
      });
      expect(measurements.fits, "Print margins at " + width + "px").toBe(true);
      expect(measurements.centreOffset, "Horizontal alignment at " + width + "px").toBeLessThan(1);
    }
    if (width === 384) {
      await shop.locator(".foil-pack-face img").evaluateAll(async imgs => {
        await Promise.all(imgs.map(img => (img as HTMLImageElement).decode()));
      });
      await shop.locator('.pack-family[data-family="PREMIUM"]').screenshot({ path: testInfo.outputPath("premium-packs-mobile.png") });
    }
  }
});
