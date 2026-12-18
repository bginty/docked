import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  downloadPrefix,
  dynastyDeckPreview,
  productName,
  productTitle,
} from "../../src/brand/customer-brand";
import { fantasyAssets } from "../../src/brand/fantasy-assets";
import { pullImageDetails } from "../../src/components/pack-pull-image";
import { previewPackReceipt } from "../../src/components/pack-opening-preview";
import manifest from "../../src/app/manifest";
import { PaidLaunchHome } from "../../src/components/paid-launch-home";
import { finishedFoilPack } from "../../src/core/foil-pack-artwork";
import {
  publicOrigin,
  publicSearchEnabled,
} from "../../src/server/public-search";

test("customer presentation is opt-in and does not move existing installations or product links", () => {
  const draft =
    dynastyDeckPreview ||
    process.env.NEXT_PUBLIC_CUSTOMER_BRAND === "dynasty-deck";
  assert.equal(
    dynastyDeckPreview,
    process.env.NEXT_PUBLIC_DYNASTY_DECK_PREVIEW === "true",
  );
  assert.equal(productName, draft ? "Dynasty Deck" : "Docked");
  assert.equal(downloadPrefix, draft ? "dynasty-deck" : "docked");
  assert.equal(productTitle, draft ? "Dynasty Deck" : "Docked Fantasy");
  const pwa = manifest();
  assert.equal(pwa.short_name, productName);
  assert.equal(pwa.id, "/home");
  assert.equal(pwa.start_url, "/app");
  assert.equal(pwa.icons?.[0].src, "/brand/docked/icons/docked-icon-192.png");
  assert.equal(
    fantasyAssets.compact,
    draft
      ? "/brand/dynasty-deck/nameplate.svg"
      : "/brand/docked/logos/docked-wordmark-compact-400w.webp",
  );
  const home = renderToStaticMarkup(
    createElement(PaidLaunchHome, { canRegister: true }),
  );
  assert.ok(home.includes('alt="' + productName + '"'));
  assert.equal(home.includes("foil-preview-nameplate"), draft);
  assert.ok(home.includes("docked-fantasy/id6838915065"));
  assert.ok(home.includes("details?id=docked.fantasy"));
  assert.equal(
    publicOrigin,
    dynastyDeckPreview || process.env.SITE_URL === "https://dynastydeck.com"
      ? "https://dynastydeck.com"
      : "https://docked.com.au",
  );
  assert.doesNotMatch(home, /https?:\/\/dynastydeck\./i);
});

test("all generated pull downloads pass the Android save filename check", () => {
  const java = readFileSync("android/app/src/main/java/au/com/docked/app/DockedPullImagePlugin.java", "utf8");
  const pattern = java.match(/filename\.matches\(("[^"]+")\)/)?.[1];
  assert.ok(pattern);
  const allowed = new RegExp("^(?:" + JSON.parse(pattern) + ")$");
  for (const sport of ["afl", "nrl", "nfl"] as const) {
    for (const card of previewPackReceipt(sport).cards) {
      const { filename } = pullImageDetails(card);
      assert.ok(filename.startsWith(downloadPrefix + "-"));
      assert.match(filename, allowed);
    }
  }
  assert.match("docked-afl-core-pull.png", allowed);
  assert.match("dynasty-deck-afl-ultra-rare-pull.png", allowed);
  for (const invalid of ["other-afl-core-pull.png", "dynasty-deck-../card-pull.png", "docked-core-pull.jpg"])
    assert.doesNotMatch(invalid, allowed);
});

test("pack identity stays stable across sport and display name", () => {
  for (const sport of ["afl", "nrl", "nfl"]) {
    for (const options of [{ core: true }, { premium: true }, {}]) {
      const pack = finishedFoilPack({ name: "", sport, count: 9, ...options });
      assert.ok(pack);
      assert.ok(pack.label.startsWith(productName + " "));
      assert.ok(pack.src.startsWith("/brand/docked/packs/"));
      assert.equal(pack.sport, sport);
      assert.equal(pack.count, 9);
    }
  }
});

test("the draft blocks indexing and the active brand has a dedicated share image", async () => {
  if (dynastyDeckPreview) assert.equal(await publicSearchEnabled(), false);
  assert.equal(
    fantasyAssets.social,
    productName === "Docked"
      ? "/brand/docked/social/docked-open-graph-1200x630.jpg"
      : "/brand/dynasty-deck/link-preview.jpg",
  );
  assert.equal(
    readFileSync("public" + fantasyAssets.social).readUInt16BE(0),
    0xffd8,
  );
});
