import { chromium, webkit } from "@playwright/test";
import { dynastyFixture } from "./dynasty-fixture";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import {
  packFixture,
  packMember,
  packNow,
} from "../tests/fixtures/pack-economy";
import { memberTestView } from "../src/core/member-test-wallet";
import { paidPackCatalogueUpgrade } from "../src/core/card-economy";
import { commercialPackOffers } from "../src/core/paid-pack-catalogue";
import type { PackShopState } from "../src/core/pack-shop-state";

function previewShop(): PackShopState {
  const state = packFixture("nfl");
  paidPackCatalogueUpgrade(state.economy!, packNow);
  const view = memberTestView(state, packMember.id, [], false, packNow);
  const products = view.products.map((p) => {
    const offer = commercialPackOffers.find(
      (item) => item.type === p.tier && item.cards === p.cards,
    );
    assert.ok(offer);
    return { ...p, price: offer.priceCredits };
  });
  return {
    member: view.member,
    economyEnabled: true,
    environment: "commercial",
    wallet: { spendable: 4900 },
    products,
    packs: [],
  };
}
const out = path.resolve("tmp/dynasty-deck-preview");
mkdirSync(out, { recursive: true });
// No credentials or remote site are needed for the local fixture.
async function main() {
  const { code, css } = await dynastyFixture();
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
      await page.addInitScript(
        (shopProof) => Object.assign(window, { shopProof }),
        previewShop(),
      );
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        if (
          url.origin !== "https://draft.invalid" ||
          route.request().method() !== "GET"
        )
          return route.abort();
        if (url.pathname === "/api/rewards/core")
          return route.fulfill({ json: { enabled: false } });
        if (["/", "/signup", "/packs", "/shop"].includes(url.pathname))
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
        ["shop", "/shop", 390, 844],
        ["shop-narrow", "/shop", 320, 740],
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
        if (url === "/shop") {
          const store = await page.locator("body").innerText();
          assert.match(store, /Dynasty Credits/i);
          assert.match(store, /4,900/);
        }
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
        // Render the website's own hero into the large link preview. Use the
        // card fan without a phone screen so a cached collection isn't shown.
        await page.setViewportSize({ width: 1200, height: 630 });
        await page.goto("https://draft.invalid/", { waitUntil: "load" });
        await page.locator(".dh-card").first().waitFor();
        await page.addStyleTag({
          content: `
          .dh-header,.dh-phone,.dh-copy > :is(.dh-button,nav),.dh-body {display:none!important}
          .docked-home .dh-hero-inner {height:630px;width:1070px;padding:0;grid-template-columns:1fr 1fr}
          .docked-home .dh-copy h1 {font-size:92px;margin:38px 0 26px}
          .docked-home .dh-copy > p {font-size:23px;line-height:1.35;font-weight:600;max-width:24ch;margin:0;color:#cbe6ff}
          .docked-home .dh-copy > img {width:365px;height:auto;display:block}
          .docked-home .dh-product {width:520px;aspect-ratio:1}
          .docked-home .dh-card {width:56%;left:42%;bottom:6%;transform:rotate(5deg)}
          .docked-home .dh-card:nth-child(2) {left:22%;bottom:8%;transform:rotate(-6deg) scale(.95)}
          .docked-home .dh-card:first-child {left:2%;bottom:8%;transform:rotate(-16deg) scale(.89)}
          .dh-product::before {background:radial-gradient(ellipse,#106cc879,transparent 70%);inset:-10%}
        `,
        });
        await page.evaluate(async () => {
          document
            .querySelector(".dh-copy")!
            .prepend(document.querySelector(".dh-brand img")!.cloneNode());
          await document.fonts.ready;
          await Promise.all(
            [
              ...document.querySelectorAll<HTMLImageElement>(
                ".dh-copy img, .dh-fan img",
              ),
            ].map((i) => i.decode()),
          );
        });
        assert.equal(await page.locator(".dh-card").count(), 3);
        assert.deepEqual(errors, []);
        await page.screenshot({
          path: path.join(out, "link-preview.jpg"),
          type: "jpeg",
          quality: 93,
        });
        // Same live components at the dimensions of the current Play listing.
        await page.setViewportSize({ width: 1024, height: 500 });
        await page.addStyleTag({
          content: `
          .docked-home .dh-hero-inner {height:500px;width:902px}
          .docked-home .dh-copy h1 {font-size:73px;margin:26px 0 20px}
          .docked-home .dh-copy > img {width:310px}
          .docked-home .dh-copy > p {font-size:20px}
          .docked-home .dh-product {width:420px}
        `,
        });
        for (const item of await page
          .locator(".dh-copy > img,.dh-copy h1,.dh-card")
          .all()) {
          const box = await item.boundingBox();
          assert.ok(
            box &&
              box.x > 0 &&
              box.y > 0 &&
              box.x + box.width < 1024 &&
              box.y + box.height < 500,
          );
        }
        await page.screenshot({
          path: path.join(out, "play-feature.png"),
          type: "png",
        });
        await page.setViewportSize({ width: 650, height: 880 });
        for (const proof of ["signup", "member-referral"]) {
          await page.setContent(
            readFileSync(
              path.join(
                out,
                process.argv.includes("--future-operator")
                  ? "future-operator"
                  : ".",
                proof + ".html",
              ),
              "utf8",
            ),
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
