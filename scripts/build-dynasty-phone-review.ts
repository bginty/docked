/** Produce static pages for an isolated preview. Never export a live app session. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { transformSync } from "esbuild";
import { chromium, webkit } from "@playwright/test";
import { dynastyFixture } from "./dynasty-fixture";

const out = path.resolve("tmp/dynasty-phone");
const base = path.resolve("public");
const files = new Map<string, { file: string; sha: string; size: number }>();
function emit(file: string, data: string | Buffer) {
  const dest = path.resolve(out, file);
  assert.ok(dest.startsWith(out + path.sep));
  mkdirSync(path.dirname(dest), { recursive: true });
  writeFileSync(dest, data);
  files.set(file, {
    file,
    sha: createHash("sha1").update(data).digest("hex"),
    size: Buffer.byteLength(data),
  });
}
function localAsset(url: string) {
  const source = path.resolve(base, "." + url);
  assert.ok(
    source.startsWith(base + path.sep) &&
      /^\/brand\/[a-zA-Z0-9_./-]+\.(webp|png|svg|woff2|jpg)$/.test(url),
    url,
  );
  assert.ok(existsSync(source), url);
  if (!files.has(url.slice(1))) emit(url.slice(1), readFileSync(source));
}
const pages = ["index", "signup", "login", "cards", "packs", "email"];
const icon = "/brand/docked/icons/docked-icon-192.png";
const label = "/brand/dynasty-deck/nameplate.svg";
const launch = {
  headless: true,
  ...(process.platform === "win32" ? { channel: "msedge" } : {}),
};
async function main() {
  const { code, css } = await dynastyFixture();
  const styles =
    css +
    "\n" +
    readFileSync("tests/fixtures/dynasty-phone-review.css", "utf8");
  const browser = await chromium.launch(launch);
  const used = new Set<string>();
  const proofs = [
    ["signup", "Verify email"],
    ["recovery", "Reset password"],
    ["member-referral", "Friend invitation"],
    ["owner-referral", "Owner invitation"],
  ].map(([key, title]) => ({
    title,
    html: readFileSync("tmp/dynasty-deck-preview/" + key + ".html", "utf8"),
  }));
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
      serviceWorkers: "block",
    });
    page.on("pageerror", (error) => console.error(error.message));
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (
        url.origin !== "https://review.invalid" ||
        route.request().method() !== "GET"
      )
        return route.abort();
      if (url.pathname === "/render.js")
        return route.fulfill({
          contentType: "application/javascript",
          body: code,
        });
      if (url.search === "?phone")
        return route.fulfill({
          contentType: "text/html",
          body:
            '<!doctype html><html data-appearance="dark"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
            styles +
            '</style></head><body class="fantasy-mode" data-brand-preview="dynasty-deck"><div id="root"></div><script src="/render.js"></script></body></html>',
        });
      if (!url.pathname.startsWith("/brand/")) return route.abort();
      used.add(url.pathname);
      return route.fulfill({ path: path.resolve(base, "." + url.pathname) });
    });
    for (const name of pages) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("https://review.invalid/" + name + "?phone");
      await page.locator(".proof-tabs").waitFor({ timeout: 6000 });
      await page.evaluate((proofs) => {
        document.querySelectorAll("picture source").forEach((x) => x.remove());
        for (const img of document.images) {
          img.removeAttribute("srcset");
          img.removeAttribute("sizes");
          img.loading = "eager";
          const original = img.getAttribute("src");
          if (original?.endsWith("-800.webp"))
            img.setAttribute("src", original.replace("-800.webp", "-480.webp"));
        }
        for (const el of document.querySelectorAll(
          "input,textarea,select,button",
        )) {
          el.setAttribute("disabled", "");
          el.removeAttribute("name");
          el.removeAttribute("autocomplete");
          if (el.matches("input")) el.removeAttribute("value");
        }
        for (const form of document.querySelectorAll("form")) {
          form.removeAttribute("action");
          form.setAttribute("inert", "");
        }
        const area = document.getElementById("proof-emails");
        if (area) {
          for (const { title, html } of proofs) {
            const doc = new DOMParser().parseFromString(html, "text/html");
            doc.body.firstElementChild?.remove();
            const details = document.createElement("details");
            const summary = document.createElement("summary");
            summary.textContent = title;
            const content = document.createElement("div");
            content.className = "proof-message";
            content.innerHTML = doc.body.innerHTML;
            details.append(summary, content);
            if (!area.childElementCount) details.open = true;
            area.append(details);
          }
        }
        for (const a of document.querySelectorAll<HTMLAnchorElement>(
          "a[href]",
        )) {
          const href = a.getAttribute("href")!;
          if (href.startsWith("#") || a.closest(".proof-tabs") || href === "/")
            continue;
          if (href.startsWith("/app/signup")) a.href = "/signup.html";
          else if (href.startsWith("/app/login")) a.href = "/login.html";
          else if (href.startsWith("/fantasy/cards")) a.href = "/packs.html";
          else if (href.startsWith("/app/recover")) a.href = "/email.html";
          else {
            a.removeAttribute("href");
            a.setAttribute("aria-disabled", "true");
          }
        }
        document
          .querySelectorAll(".dh-odds,.dh-footer nav,script")
          .forEach((x) => x.remove());
        const download =
          document.querySelector<HTMLAnchorElement>(".dh-download");
        if (download) {
          download.href = "/cards.html";
          download.textContent = "View cards";
        }
        const link = document.querySelector<HTMLAnchorElement>(
          ".signup-footer a[href='/app/login']",
        );
        if (link) link.setAttribute("href", "/login.html");
      }, proofs);
      for (const width of [390, 1366]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all(Array.from(document.images).map((i) => i.decode()));
        });
      }
      for (const src of await page
        .locator("img")
        .evaluateAll((imgs) => imgs.map((i) => i.getAttribute("src") ?? "")))
        if (src.startsWith("/")) localAsset(src);
      const body = await page.locator("#root").innerHTML();
      assert.doesNotMatch(
        body,
        /<script|\son\w+=|href="(?!\/|#)|src="(?!\/brand\/|data:image\/)|\saction=/i,
      );
      const title =
        name === "index"
          ? "Build your dynasty"
          : name === "email"
            ? "Member emails"
            : name === "signup"
              ? "Sign up"
              : name[0].toUpperCase() + name.slice(1);
      emit(
        name + ".html",
        '<!doctype html><html lang="en" data-appearance="dark"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow,noarchive"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#071630"><title>Dynasty Deck · ' +
          title +
          ' · Preview</title><link rel="icon" href="' +
          icon +
          '"><link rel="stylesheet" href="/design.css"></head><body class="fantasy-mode" data-brand-preview="dynasty-deck"><div id="root">' +
          body +
          "</div></body></html>",
      );
    }
  } finally {
    await browser.close();
  }
  localAsset(label);
  localAsset(icon);
  for (const asset of used)
    if (
      /\.(woff2|webp|png|svg|jpg)$/.test(asset) &&
      !asset.includes("foil-v2/")
    )
      localAsset(asset);
  const clean = styles.replace(
    /url\(\s*["']?(\/[^"')\s]+)["']?\s*\)/g,
    (_all, url: string) => {
      if (files.has(url.slice(1))) return 'url("' + url + '")';
      return "none";
    },
  );
  emit(
    "design.css",
    transformSync(clean, { loader: "css", minify: true }).code,
  );
  emit("robots.txt", "User-agent: *\nDisallow: /\n");
  emit(
    "vercel.json",
    JSON.stringify({
      framework: null,
      buildCommand: null,
      installCommand: null,
      cleanUrls: false,
      headers: [
        {
          source: "/(.*)",
          headers: [
            { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
            { key: "Referrer-Policy", value: "no-referrer" },
            {
              key: "Content-Security-Policy",
              value:
                "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
            },
          ],
        },
      ],
    }),
  );
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch(
      engine === chromium ? launch : { headless: true },
    );
    try {
      const page = await browser.newPage({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        serviceWorkers: "block",
      });
      const missing = new Set<string>();
      await page.route("**/*", (route) => {
        const u = new URL(route.request().url()),
          file = u.pathname === "/" ? "index.html" : u.pathname.slice(1);
        if (u.origin !== "https://review.invalid" || !files.has(file)) {
          missing.add(u.pathname);
          return route.abort();
        }
        return route.fulfill({ path: path.join(out, file) });
      });
      for (const name of pages) {
        await page.goto("https://review.invalid/" + name + ".html");
        await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all(Array.from(document.images).map((i) => i.decode()));
        });
        assert.equal(
          await page
            .locator(
              "script,input:enabled,button:enabled,select:enabled,textarea:enabled",
            )
            .count(),
          0,
        );
        for (const href of await page
          .locator("a[href]")
          .evaluateAll((as) => as.map((a) => a.getAttribute("href")!))) {
          assert.ok(
            href === "/" || href.startsWith("#") || files.has(href.slice(1)),
            href,
          );
        }
        await page.screenshot({
          path: path.resolve(
            "tmp/dynasty-deck-preview/phone-" +
              name +
              "-" +
              engine.name() +
              ".png",
          ),
        });
        for (const width of [320, 390, 430, 1366]) {
          await page.setViewportSize({ width, height: 844 });
          const over = await page.evaluate(() => {
            document
              .querySelectorAll("details")
              .forEach((d) => (d.open = true));
            const widths = Array.from(
              document.querySelectorAll<HTMLElement>(
                ".proof-message, .proof-panel details",
              ),
            ).map((d) => d.scrollWidth - d.clientWidth);
            return Math.max(
              document.documentElement.scrollWidth - innerWidth,
              ...widths,
            );
          });
          assert(over <= 1, name + " " + width + " overflow " + over);
        }
        await page.setViewportSize({ width: 390, height: 844 });
      }
      assert.deepEqual([...missing], []);
      console.log(engine.name(), "six screens, four widths passed");
    } finally {
      await browser.close();
    }
  }
  writeFileSync(
    path.resolve("tmp/dynasty-files.json"),
    JSON.stringify([...files.values()]),
  );
  console.log(
    "Review files",
    files.size,
    "bytes",
    [...files.values()].reduce((n, f) => n + f.size, 0),
  );
}
main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
