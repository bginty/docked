import { expect, test } from "@playwright/test";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

// A minimum font size on mobile can enlarge lettering independently of the wrapper.
test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 2,
  launchOptions: { args: ["--blink-settings=minimumFontSize=12"] } });

test("American Football remains accessible without a printed sport name on mobile packs", async ({ page }, testInfo) => {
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
  const faces = shop.locator(".foil-pack-face");
  await expect(faces).toHaveCount(8);
  await expect(shop.locator(".foil-sport-name")).toHaveCount(0);
  await expect(shop.getByRole("img", { name: /American Football/ })).toHaveCount(8);
  for (const width of [320, 360, 384, 412, 768]) {
    await page.setViewportSize({ width, height: 915 });
    await shop.scrollIntoViewIfNeeded();
    for (const face of await faces.all()) {
      await expect(face).not.toContainText(/American Football|NFL/i);
      const fit = await face.evaluate(node => {
        const rect = node.getBoundingClientRect();
        if (node.getAttribute("data-tier") === "CORE") {
          const count = node.querySelector(".foil-core-count")!;
          const box = count.getBoundingClientRect();
          return box.top >= rect.top && box.bottom <= rect.bottom && count.scrollWidth <= count.clientWidth;
        }
        const inset = getComputedStyle(node, "::after");
        return inset.content !== "none" && inset.backgroundImage !== "none" &&
          parseFloat(inset.top) <= rect.height * .50 &&
          parseFloat(inset.height) >= rect.height * .065 &&
          parseFloat(inset.width) >= rect.width * .4;
      });
      expect(fit, "Pack face at " + width + "px").toBe(true);
    }
    if (width === 384) {
      await shop.locator(".foil-pack-face img").evaluateAll(async imgs => {
        await Promise.all(imgs.map(img => (img as HTMLImageElement).decode()));
      });
      await shop.locator('.pack-family[data-family="PREMIUM"]').screenshot({ path: testInfo.outputPath("premium-packs-mobile.png") });
    }
  }
});
