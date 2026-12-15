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
const emailLabels = [
  [
    mail + "presentation.mjs",
    [
      ["your Docked account.", "your Dynasty Deck account.", 3],
      ["Sign in to Docked", "Sign in to Dynasty Deck"],
      ["your Docked sign-in email", "your Dynasty Deck sign-in email"],
      ["invited to Docked.", "invited to Dynasty Deck."],
      ['alt="Docked logo"', 'alt="Dynasty Deck logo"'],
      [">DOCKED</td>", ">DYNASTY DECK</td>"],
      ["The Docked team", "The Dynasty Deck team"],
      ["Docked is operated by", "Dynasty Deck is operated by"],
    ],
  ],
  [
    mail + "mail.mjs",
    [
      "Verify your Docked email",
      "Reset your Docked password",
      "Sign in to Docked",
      "Confirm your Docked email change",
      "Your Docked invitation",
    ].map((s) => [s, s.replace("Docked", brand)]),
  ],
  [
    mail + "friend-invitation.mjs",
    [
      tag,
      ...[
        "invited you to DOCKED",
        "A DOCKED owner",
        "friend asked DOCKED",
        "Join DOCKED",
        "DOCKED · Ginty",
      ].map((s) => [s, s.replace("DOCKED", brand.toUpperCase())]),
    ],
  ],
  [
    mail + "referral.mjs",
    [
      ["Your Docked referral pack", "Your Dynasty Deck referral pack"],
      ["in Docked’s Round 1", "in Dynasty Deck’s Round 1"],
    ],
  ],
];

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
// Future operator and website proof. Keep senders, delivery allowlists and auth routing intact.
const newFooter = [
  "Ginty United Investments Pty Ltd · ABN 78 606 187 106",
  "Dynasty Deck Pty Ltd · ABN 74 705 005 830",
];
const help = ["support@docked.com.au", "support@dynastydeck.com"];
const website = ["https://docked.com.au", "https://dynastydeck.com"];
const handoverEdits = new Map([
  [
    mail + "presentation.mjs",
    [newFooter, help, website, [">docked.com.au</a>", ">dynastydeck.com</a>"]],
  ],
  [mail + "friend-invitation.mjs", [newFooter, [...help, 2], [...website, 3]]],
  [mail + "referral.mjs", [help, website]],
  [
    mail + "router.mjs",
    [
      [
        "Docked — Ginty United Investments Pty Ltd\\nABN 78 606 187 106",
        "Dynasty Deck — Dynasty Deck Pty Ltd\\nABN 74 705 005 830",
      ],
    ],
  ],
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
    email: futureOperator
      ? [...emailLabels, [mail + "router.mjs", []]]
      : emailLabels,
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
        branded
          .replaceAll("Dynasty Deck", "Docked")
          .replaceAll("DYNASTY DECK", "DOCKED"),
        before,
        path,
      );
      write(join(cwd, "a", path), before);
      write(join(cwd, "b", path), text);
    }
    if (name !== "email" && files.every(([path]) =>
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
          ? "Future operator and website proof. Sender and auth routing unchanged. Pending new domain, effective date and approval."
          : "Brand proof only. Existing operator and service addresses retained.",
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
