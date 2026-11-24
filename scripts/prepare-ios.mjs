/** Repeatable preparation only. Does not sign, upload, buy, or enable IAP. */
import assert from "node:assert/strict";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { readPreviewPin, readShippingReviewPin, reviewOrigin } from "./ios-preview-pin.mjs";
import { renderOfflineShell } from "./build-mobile-shell.mjs";
const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
assert(args.length === 0 || (args.length === 3 && args[0] === "--preview-sandbox") || (args.length === 2 && args[0] === "--app-store-review"), "Invalid iOS preparation mode");
const qa = args[0] === "--preview-sandbox" ? await readPreviewPin(args[1], args[2]) : null;
const review = args[0] === "--app-store-review" ? await readShippingReviewPin(args[1]) : null;
const release = JSON.parse(
  readFileSync("config/mobile-store-release.json", "utf8"),
);
const apple = JSON.parse(
  readFileSync("ios/App/App/DockedStoreConfiguration.json", "utf8"),
);
assert.deepEqual(release.customerSports, ["nfl", "afl", "nrl"]);
assert.deepEqual(release.territories, ["AU"]);
assert.equal(release.appleBundleId, "au.com.docked.app");
assert.equal(release.paymentsApproved, false);
assert.equal(apple.enabled, false);
assert.equal(apple.environment, "sandbox");
assert.deepEqual(apple.products, []);
assert.equal(apple.origin, "https://docked.com.au");
const productDrafts = JSON.parse(
  readFileSync("config/apple-store-product-drafts.json", "utf8"),
);
assert.equal(productDrafts.bundleId, release.appleBundleId);
assert.equal(productDrafts.territory, "AU");
assert.deepEqual(
  productDrafts.products.map((p) => p.credits),
  [700, 1900, 4900, 9900],
);
for (const p of productDrafts.products) {
  assert.equal(p.type, "consumable");
  assert.equal(p.targetPriceAUD, (p.credits / 100).toFixed(2));
}
assert.deepEqual(
  apple.releaseProducts,
  Object.fromEntries(
    productDrafts.products.map((p) => [p.suggestedId, p.credits]),
  ),
);
const env = {
  ...process.env,
  DOCKED_STORE_INTERNAL: "true",
  DOCKED_STORE_PLATFORM: "ios",
};
delete env.VERCEL_TOKEN;
function run(args) {
  const result = spawnSync(process.execPath, args, {
    env,
    stdio: "inherit",
    windowsHide: true,
  });
  if (result.error || result.status !== 0)
    throw Error("iOS preparation step failed");
}
run(["scripts/build-mobile-shell.mjs"]);
run([require.resolve("@capacitor/cli/bin/capacitor"), "sync", "ios"]);
// Capacitor resolves workspace junctions. Keep the committed SPM manifest
// portable to the signing Mac instead of recording this machine's worktree.
const spm = "ios/App/CapApp-SPM/Package.swift";
writeFileSync(
  spm,
  readFileSync(spm, "utf8").replace(
    /path: "[^"]*node_modules\/(@capacitor\/[^"/]+)"/g,
    'path: "../../../node_modules/$1"',
  ),
);
run(["scripts/build-ios-branding.mjs"]);
// Parse the real project, rather than checking source files that Xcode might omit.
const xcode = require("xcode"),
  project = xcode.project("ios/App/App.xcodeproj/project.pbxproj");
project.parseSync();
const sections = project.hash.project.objects;
const sourceIds = Object.values(sections.PBXSourcesBuildPhase)
  .filter((v) => typeof v === "object")
  .flatMap((v) => v.files.map((f) => f.value));
for (const file of [
  "DockedBillingPlugin.swift",
  "DockedBridgeViewController.swift",
  "AppStoreDestination.swift",
  "StorePurchaseCoordinator.swift",
])
  assert(
    sourceIds.some(
      (id) =>
        sections.PBXFileReference[sections.PBXBuildFile[id]?.fileRef]?.path ===
        file,
    ),
    `${file} is missing from Xcode sources`,
  );
const config = JSON.parse(
  readFileSync("ios/App/App/capacitor.config.json", "utf8"),
);
assert.equal(config.appId, release.appleBundleId);
assert.equal(config.server.url, apple.origin + "/app");
assert.equal(config.ios.appendUserAgent, "DockedIOS");
assert.equal(config.server.cleartext, false);
assert(!config.server.allowNavigation?.length);
assert(!config.plugins.DockedAppleBillingQA && !config.plugins.DockedAppleReleaseSandbox);
if (qa) {
  // Modify only generated iOS resources. All other targets and subsequent
  // normal syncs continue to use the standard Docked entry and retry URL.
  config.server.url = qa.origin + "/app";
  config.plugins.DockedAppleBillingQA = qa;
  writeFileSync("ios/App/App/capacitor.config.json", JSON.stringify(config, null, 2) + "\n");
  const html = renderOfflineShell({ platform: "ios", mode: "store-internal", entryUrl: config.server.url });
  for (const page of ["index.html", "offline.html"]) writeFileSync("ios/App/App/public/" + page, html);
}
if (review) {
  config.plugins.DockedAppleReleaseSandbox = review;
  writeFileSync("ios/App/App/capacitor.config.json", JSON.stringify(config, null, 2) + "\n");
  writeFileSync("ios/App/App/public/sandbox-offline.html", renderOfflineShell({
    platform: "ios", mode: "store-internal", entryUrl: reviewOrigin + "/app",
  }));
}
const report = {
  prepared: true,
  platform: process.platform,
  bundleId: config.appId,
  backend: config.server.url,
  sports: release.customerSports,
  billingEnabled: false,
  ...(qa ? { qaDeployment: qa.deploymentId, nativeModeRequired: "preview-sandbox" } : {}),
  ...(review ? { storeKitSandboxOrigin: review.origin, sandboxDeployment: review.deploymentId } : {}),
  signed: false,
  compiled: false,
  testFlightUploaded: false,
  next: "Build and validate on an authorised Mac with Xcode 26+, Apple Developer team and App Store Connect access.",
};
mkdirSync("docs/qa/dual-store-20261105", { recursive: true });
writeFileSync(
  "docs/qa/dual-store-20261105/ios-preparation.json",
  JSON.stringify(report, null, 2) + "\n",
);
console.log(JSON.stringify(report, null, 2));
