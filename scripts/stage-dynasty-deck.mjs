/**
 * Offline preparation only. Build separate reviewable changes against the
 * checked-out templates. No deployment, credentials or customer data.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, relative } from "node:path";
import { pathToFileURL } from "node:url";

const brand = "Dynasty Deck";
const mail = "supabase/functions/docked-auth-email/";
const tag = ["<strong>DOCKED</strong>", "<strong>DYNASTY DECK</strong>"];
const offline = ["Offline | Docked", "Offline | Dynasty Deck"];
const mobileLabels = [
  [
    "ios/App/App/SceneDelegate.swift",
    [
      "Open Docked’s website",
      "Opening Docked…",
      "Docked couldn’t verify this installation",
    ].map((s) => [s, s.replace("Docked", brand)]),
  ],
  [
    "ios/App/App/Info.plist",
    [
      ["<string>Docked</string>", "<string>Dynasty Deck</string>"],
      ["for a Docked profile", "for a Dynasty Deck profile"],
      ["in your Docked profile", "in your Dynasty Deck profile"],
    ],
  ],
  ...Object.entries({
    main: "",
    storeInternal: "",
    beta: " Beta",
    preview: " Preview",
    debug: " Preview",
  }).map(([variant, suffix]) => [
    "android/app/src/" + variant + "/res/values/strings.xml",
    ["app_name", "title_activity_main"].map((key) => [
      'name="' + key + '">Docked' + suffix + "</string>",
      'name="' + key + '">Dynasty Deck' + suffix + "</string>",
    ]),
  ]),
  [
    "capacitor.config.ts",
    ["", " Beta", " Preview"].map((suffix) => [
      '"Docked' + suffix + '"',
      '"Dynasty Deck' + suffix + '"',
    ]),
  ],
  [
    "ios/App/StoreOffline.template.html",
    [["Docked is offline", "Dynasty Deck is offline"], tag],
  ],
  [
    "mobile/offline.template.html",
    [["Docked Preview is offline", "Dynasty Deck Preview is offline"], tag],
  ],
  [
    "scripts/build-mobile-shell.mjs",
    [
      "Docked Preview",
      "Docked Beta",
      "Opening Docked…",
      "Opening Docked Preview…",
      "Retry Docked Beta",
      "Retry Docked Preview",
    ].map((s) => ['"' + s + '"', '"' + s.replace("Docked", brand) + '"']),
  ],
];
const browser = [
  ["mobile/pwa-offline.template.html", [offline, tag]],
  ["public/brand/docked/offline.html", [offline, tag]],
  ["public/offline.html", [offline, tag]],
  [
    "public/sw.js",
    [
      "New Docked trade message",
      "New Docked card offer",
      "Docked giveaways & offers",
      "Docked company announcement",
    ].map((s) => [s, s.replace("Docked", brand)]),
  ],
];
// v60 already carries the new operator and contact details. Rehearse the
// separate public-domain change without rewriting verification destinations.
const emailLabels = ["presentation", "mail", "friend-invitation", "referral", "router"]
  .map((name) => [mail + name + ".mjs", []]);

function git(args, cwd, expected = 0) {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  assert.equal(
    result.status,
    expected,
    result.stderr || "Unexpected git result",
  );
  return result.stdout;
}
const read = (path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
function write(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}
const website = ["https://docked.com.au", "https://dynastydeck.com"];
const handoverEdits = new Map([
  [mail + "presentation.mjs", [website]],
  [mail + "friend-invitation.mjs", [[...website, 3]]],
  [mail + "referral.mjs", [website]],
]);

export function stage(appleSource, { futureOperator = false } = {}) {
  const base = "tmp/dynasty-deck-preview";
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(resolve(base, "review-"));
  const source = git(["rev-parse", "HEAD"], process.cwd()).trim();
  const changes = {};
  // The store app has a separate repository. It includes a bundled startup
  // document and Apple products that are absent from the web checkout.
  const appleFiles = mobileLabels.filter(
    ([path]) => !path.startsWith("android/"),
  );
  appleFiles.push([
    "ios/App/AppStart.html",
    [["Reopen Docked", "Reopen Dynasty Deck", 2]],
  ]);
  for (const [name, files] of Object.entries({
    mobile: mobileLabels,
    ...(appleSource ? { apple: appleFiles } : {}),
    browser,
    email: emailLabels,
  })) {
    const cwd = join(dir, name);
    const checkout = name === "apple" ? appleSource : process.cwd();
    for (const [path, edits] of files) {
      const before = read(join(checkout, path));
      // A released shell is already branded. Only skip a fully matching file.
      if (name !== "email" && edits.length && edits.every(([from, to, expected = 1]) =>
          !before.includes(from) && before.split(to).length - 1 === expected)) {
        write(join(cwd, "a", path), before);
        write(join(cwd, "b", path), before);
        continue;
      }
      let text = before;
      for (const [from, to, expected = 1] of edits) {
        assert.equal(
          text.split(from).length - 1,
          expected,
          "Review changed wording in " + path + ": " + from,
        );
        text = text.replaceAll(from, to);
      }
      const branded = text;
      if (futureOperator && name === "email") {
        const extra = handoverEdits.get(path) ?? [];
        for (const [from, to, count = 1] of extra) {
          assert.equal(text.split(from).length - 1, count, path);
          text = text.replaceAll(from, to);
        }
        const reversed = [...extra]
          .reverse()
          .reduce((result, [from, to]) => result.replaceAll(to, from), text);
        assert.equal(reversed, branded);
      }
      assert.equal(
        name === "email" ? branded : branded
          .replaceAll("Dynasty Deck", "Docked")
          .replaceAll("DYNASTY DECK", "DOCKED"),
        before,
        path,
      );
      write(join(cwd, "a", path), before);
      write(join(cwd, "b", path), text);
    }
    if (files.every(([path]) =>
        read(join(cwd, "a", path)) === read(join(cwd, "b", path)))) {
      changes[name] = {
        revision: git(["rev-parse", "HEAD"], checkout).trim(),
        files: files.map(([path]) => path),
        alreadyApplied: true,
      };
      continue;
    }
    const patch = git(
      [
        "-c",
        "core.autocrlf=false",
        "diff",
        "--no-index",
        "--no-prefix",
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "--",
        "a",
        "b",
      ],
      cwd,
      1,
    );
    const file = join(dir, name + ".patch");
    write(file, patch);
    // Confirm clean application to this checkout and rollback on staged copies.
    git(["apply", "--check", file], checkout);
    const rollbackRoot = relative(process.cwd(), join(cwd, "b")).replaceAll(
      "\\",
      "/",
    );
    git(
      ["apply", "--check", "--reverse", "--directory=" + rollbackRoot, file],
      process.cwd(),
    );
    changes[name] = {
      revision: git(["rev-parse", "HEAD"], checkout).trim(),
      files: files.map(([path]) => path),
      sha256: createHash("sha256").update(patch).digest("hex"),
    };
  }
  write(
    join(dir, "manifest.json"),
    JSON.stringify(
      {
        status: futureOperator
          ? "Website proof. Sender and auth routing unchanged. Pending DNS and TLS checks."
          : "Current brand proof. Existing service addresses retained.",
        source,
        changes,
      },
      null,
      2,
    ) + "\n",
  );
  return dir;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  console.log("Review candidates prepared in", stage());
}
