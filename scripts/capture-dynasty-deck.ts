import { chromium, webkit } from "@playwright/test";
import { bundleCommunityFixture } from "../tests/fixtures/bundle-community";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
const out = path.resolve("tmp/dynasty-deck-preview");
mkdirSync(out, { recursive: true });
process.env.NEXT_PUBLIC_DYNASTY_DECK_PREVIEW = "true";
async function main() {
  const { commercialProducts } = await import("../src/core/commercial-billing");
  const code = await bundleCommunityFixture("tests/fixtures/dynasty-deck.tsx", {
    [path.resolve("src/core/commercial-billing.ts")]:
      "export const commercialProducts=" +
      JSON.stringify(
        commercialProducts.map(({ id, credits, audCents }) => ({
          id,
          credits,
          audCents,
        })),
      ) +
      ";",
  });
  const css = [
    ...readFileSync("src/app/layout.tsx", "utf8").matchAll(
      /import "\.\/([^"\n]+\.css)"/g,
    ),
  ]
    .map((m) => "src/app/" + m[1])
    .concat("src/app/docked-home.css", "src/components/signup-panel.css")
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");
  const base = path.resolve("public");
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch(
      engine === chromium
        ? {
            channel: process.platform === "win32" ? "msedge" : undefined,
            headless: true,
          }
        : { headless: true },
    );
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        deviceScaleFactor: 1,
        serviceWorkers: "block",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        if (
          url.origin !== "https://draft.invalid" ||
          route.request().method() !== "GET"
        )
          return route.abort();
        if (["/", "/signup", "/packs"].includes(url.pathname))
          return route.fulfill({
            contentType: "text/html",
            body:
              '<!doctype html><html data-appearance="dark"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
              css +
              '</style></head><body data-brand-preview="dynasty-deck" class="fantasy-mode"><div id="root"></div><script src="/bundle.js"></script></body></html>',
          });
        if (url.pathname === "/bundle.js")
          return route.fulfill({
            contentType: "application/javascript",
            body: code,
          });
        const file = path.resolve(base, "." + url.pathname);
        if (file.startsWith(base + path.sep) && existsSync(file))
          return route.fulfill({ path: file });
        console.log("Missing", url.pathname);
        return route.fulfill({ status: 404 });
      });
      for (const [name, url, width, height] of [
        ["home", "/", 390, 844],
        ["signup", "/signup", 390, 844],
        ["slim", "/signup", 320, 740],
        ["desktop", "/", 1366, 850],
        ["packs", "/packs", 800, 514],
      ] as const) {
        await page.setViewportSize({ width, height });
        await page.goto("https://draft.invalid" + url, { waitUntil: "load" });
        await page
          .locator('img[src*="nameplate"]')
          .first()
          .waitFor({ timeout: 5000 });
        await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all(
            Array.from(document.images)
              .filter((i) => i.loading !== "lazy")
              .map((i) => i.decode().catch(() => {})),
          );
        });
        const m = await page.evaluate(() => ({
          width: document.documentElement.scrollWidth,
          wordmark: Array.from(document.images).some(
            (i) => i.currentSrc.includes("nameplate") && i.naturalWidth > 0,
          ),
          title: document.querySelector("h1")?.textContent,
          old: document.body.innerText.match(/.{0,10}\bDOCKED\b.{0,15}/gi),
        }));
        console.log(engine.name(), name, JSON.stringify(m));
        assert(m.wordmark);
        assert(m.width <= width + 1);
        assert.equal(m.old, null);
        assert.deepEqual(errors, []);
        if (url === "/signup") assert.match(m.title ?? "", /Join Dynasty Deck/);
        if (name === "packs")
          assert.equal(
            await page.locator(".foil-preview-nameplate").count(),
            3,
          );
        await page.screenshot({
          path: path.join(
            out,
            name + (engine === webkit ? "-webkit" : "") + ".png",
          ),
        });
      }
      if (engine === chromium) {
        await page.setViewportSize({ width: 650, height: 880 });
        for (const proof of ["signup", "member-referral"]) {
          await page.setContent(
            readFileSync(path.join(out, proof + ".html"), "utf8"),
          );
          assert.equal(await page.locator("a[href]").count(), 0);
          await page.screenshot({
            path: path.join(out, proof + "-email.png"),
            fullPage: true,
          });
        }
      }
    } finally {
      await browser.close();
    }
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
