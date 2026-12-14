/**
 * Local, unsigned Capacitor rehearsal. Use the dedicated iOS release source.
 * Never build a store update from the web checkout's legacy Apple manifest.
 * No signing, Gradle tasks, receipts, remote applications or store requests.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { stage } from "./stage-dynasty-deck.mjs";

const load = createRequire(import.meta.url);
const read = (path) => readFileSync(path, "utf8");
const json = (path) => JSON.parse(read(path));
const git = (cwd, ...args) =>
  execFileSync("git", args, { cwd, encoding: "utf8", windowsHide: true });
const apple = resolve(process.argv[2] || ".");
assert.equal(
  git(apple, "rev-parse", "HEAD").trim(),
  "1a51954f45ed3def869cff1805506da6db104940",
  "Review any new dedicated Apple release source before using it.",
);
assert.equal(
  git(apple, "status", "--porcelain", "--untracked-files=no").trim(),
  "",
  "Use a clean iOS checkout.",
);
const web = process.cwd();
const dir = stage(apple);
const report = {
  source: json(join(dir, "manifest.json")).source,
  signed: false,
  uploaded: false,
};
const shared = [
  "package.json",
  "package-lock.json",
  "capacitor.config.ts",
  "tsconfig.json",
  "mobile",
  "src/brand/brand-tokens.json",
  "public/brand/docked/icons",
  "config/mobile-store-release.json",
  "scripts/build-mobile-shell.mjs",
  "scripts/store-internal-target.mjs",
  "scripts/android-preview-config.mjs",
  "scripts/android-owner-qa-config.mjs",
  "scripts/android-live-beta-config.mjs",
  "ios/App/StoreOffline.template.html",
];
const deps = realpathSync("node_modules");
const amounts = [700, 1900, 4900, 9900, 25000, 50000];
for (const platform of ["ios", "android"]) {
  const ios = platform === "ios";
  const source = ios ? apple : web;
  const project = join(dir, platform + "-sync");
  const patch = ios ? "apple" : "mobile";
  const files = git(
    source,
    "ls-files",
    "-z",
    "--",
    ...shared,
    ...(ios
      ? [
          "ios",
          "scripts/prepare-ios.mjs",
          "scripts/build-ios-branding.mjs",
          "scripts/build-app-icons.mjs",
          "scripts/ios-preview-pin.mjs",
          "config/hosted-preview.json",
          "config/apple-store-product-drafts.json",
        ]
      : [
          "android",
          "config/proposed-google-credit-product.json",
          "config/proposed-google-credit-product-500.json",
          "config/store-credit-package-drafts.json",
          "config/affordable-credit-products.json",
        ]),
  );
  const edited = new Set(json(join(dir, "manifest.json")).changes[patch].files);
  for (const path of files.split("\0").filter(Boolean)) {
    if (
      /(?:\.jks|\.keystore|\.p8|\.pem|\.p12|google-services\.json|local\.properties)$/i.test(
        path,
      )
    )
      continue;
    const target = join(project, path);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(
      edited.has(path) ? join(dir, patch, "b", path) : join(source, path),
      target,
    );
  }
  // Resolve the existing pinned tools. This is a copy of tracked sources only.
  const packages = json(join(project, "package-lock.json")).packages;
  for (const key of [
    "@capacitor/core",
    "@capacitor/cli",
    "@capacitor/" + platform,
  ]) {
    assert.equal(
      packages["node_modules/" + key].version,
      json(join(deps, key, "package.json")).version,
    );
  }
  // Each copy already inherits the pinned packages from this project.
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([name]) =>
        /^(PATH|SYSTEMROOT|COMSPEC|PATHEXT|TEMP|TMP|USERPROFILE|HOME|LOCALAPPDATA|APPDATA|WINDIR|PROGRAMFILES)$/i.test(
          name,
        ),
      ),
    ),
    CI: "true",
    CAPACITOR_DISABLE_TELEMETRY: "1",
    npm_config_offline: "true",
    DOCKED_STORE_INTERNAL: "true",
    DOCKED_STORE_PLATFORM: platform,
    DOCKED_CUSTOMER_SHELL: "true",
  };
  const run = (...args) =>
    execFileSync(process.execPath, args, {
      cwd: project,
      env,
      windowsHide: true,
      stdio: "inherit",
    });
  if (ios) run("scripts/prepare-ios.mjs");
  else {
    run("scripts/build-mobile-shell.mjs");
    run(load.resolve("@capacitor/cli/bin/capacitor"), "sync", "android");
  }
  const assets = join(
    project,
    ios ? "ios/App/App" : "android/app/src/main/assets",
  );
  const config = json(join(assets, "capacitor.config.json"));
  assert.equal(config.appName, "Dynasty Deck");
  assert.equal(config.appId, ios ? "au.com.docked.app" : "docked.fantasy");
  assert.equal(config.server.url, "https://docked.com.au/app");
  assert.equal(config.server.cleartext, false);
  assert.equal(config.server.errorPath, "offline.html");
  const offline = read(join(assets, "public/offline.html")).replaceAll(
    "\r\n",
    "\n",
  );
  assert.match(offline, /<strong>DYNASTY DECK<\/strong>/);
  assert.match(offline, /Opening Dynasty Deck…/);
  const visible = offline
    .replace(/<style>[\s\S]*?<\/style>/g, "")
    .replace(/<[^>]*>/g, "");
  assert.doesNotMatch(visible, /preview|test-credit/i);
  assert.ok(!offline.includes("{{"));
  for (const element of ["style", "script"]) {
    const content = offline.match(
      new RegExp("<" + element + ">([\\s\\S]*?)</" + element + ">"),
    )?.[1];
    assert.ok(content);
    assert.ok(
      offline.includes(
        "sha256-" + createHash("sha256").update(content).digest("base64"),
      ),
    );
  }
  if (ios) {
    const credits = json(
      join(assets, "DockedStoreConfiguration.json"),
    ).releaseProducts;
    for (const amount of amounts)
      assert.equal(credits["au.com.docked.credits" + amount + ".v1"], amount);
    assert.deepEqual(
      credits,
      json(join(apple, "ios/App/App/DockedStoreConfiguration.json"))
        .releaseProducts,
    );
    assert.equal(config.ios.appendUserAgent, "DockedIOS");
    assert.match(
      read(join(assets, "public/app/index.html")),
      /Reopen Dynasty Deck/,
    );
    assert.match(
      read(join(assets, "SceneDelegate.swift")),
      /Opening Dynasty Deck/,
    );
    assert.match(
      read(join(assets, "Info.plist")),
      /<key>CFBundleDisplayName<\/key>\s*<string>Dynasty Deck<\/string>/,
    );
  } else {
    for (const variant of [
      "main",
      "storeInternal",
      "preview",
      "debug",
      "beta",
    ]) {
      const label =
        "Dynasty Deck" +
        (variant === "beta"
          ? " Beta"
          : ["preview", "debug"].includes(variant)
            ? " Preview"
            : "");
      const xml = read(
        join(project, "android/app/src", variant, "res/values/strings.xml"),
      );
      for (const key of ["app_name", "title_activity_main"])
        assert.ok(xml.includes('name="' + key + '">' + label + "</string>"));
    }
    const gradle = read(join(project, "android/app/build.gradle"));
    assert.equal(gradle, read(join(web, "android/app/build.gradle")));
    assert.match(gradle, /DOCKED_COMMERCIAL_PRODUCTS.*higherCreditProducts/);
    const products = [];
    for (const file of [
      "proposed-google-credit-product.json",
      "proposed-google-credit-product-500.json",
      "store-credit-package-drafts.json",
      "affordable-credit-products.json",
    ]) {
      const catalogue = json(join(project, "config", file));
      assert.deepEqual(catalogue, json(join(web, "config", file)));
      products.push(...(catalogue.products ?? [catalogue.product]));
    }
    assert.equal(new Set(products.map((item) => item.id)).size, amounts.length);
    assert.deepEqual(
      products.map((item) => item.credits).sort((a, b) => a - b),
      amounts,
    );
    for (const n of [25000, 50000])
      assert.ok(
        products.some(
          (p) => p.id === "docked_credits_" + n + "_v1" && p.credits === n,
        ),
      );
  }
  report[platform] = {
    source: git(source, "rev-parse", "HEAD").trim(),
    name: config.appName,
    identifier: config.appId,
    entry: config.server.url,
    credits: amounts,
    creditConfigurationUnchanged: true,
    offlineVerified: true,
  };
}
assert.equal(
  read(join(dir, "ios-sync/ios/App/App/public/offline.html")).replaceAll(
    "\r\n",
    "\n",
  ),
  read(
    join(dir, "android-sync/android/app/src/main/assets/public/offline.html"),
  ).replaceAll("\r\n", "\n"),
  "Compare both packaged customer offline screens.",
);
writeFileSync(
  join(dir, "mobile-report.json"),
  JSON.stringify(report, null, 2) + "\n",
);
console.log("Unsigned mobile preparation checked in", dir);
