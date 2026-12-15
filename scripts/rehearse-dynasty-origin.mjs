/**
 * Run an exact-host rehearsal using copies, never the production manifest.
 * No credentials, network, project settings, approval records or writes to src.
 * These partial candidates are strictly for review, not release inputs.
 */
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { productionOriginBound } from "../src/core/hosted-production.mjs";

const read = (path) => readFileSync(path, "utf8");
const { primary, aliases } = JSON.parse(
  read("config/dynasty-deck-domains.json"),
);
assert.equal(primary, "dynastydeck.com");
const before = "https://docked.com.au";
const after = "https://" + primary;
const parent = resolve("tmp/dynasty-deck-preview");
mkdirSync(parent, { recursive: true });
const dir = mkdtempSync(join(parent, "origin-"));
const website = [before, after];

async function isolated(file, changes) {
  const source = "src/core/" + file;
  let text = read(source);
  for (const [from, to] of changes) {
    assert.equal(
      text.split(from).length - 1,
      1,
      "Review the host binding in " + file,
    );
    text = text.replace(from, to);
  }
  const outfile = join(dir, file + ".fixture.cjs");
  writeFileSync(
    join(dir, file + ".review.txt"),
    "// Offline fixture only.\n" + text,
  );
  buildSync({
    stdin: {
      contents: text,
      loader: file.endsWith(".ts") ? "ts" : "js",
      resolveDir: resolve("src/core"),
      sourcefile: source,
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile,
  });
  return (await import(pathToFileURL(outfile).href)).default;
}

const host = await isolated("hosted-production.mjs", [
  website,
  [
    '["docked.com.au", "www.docked.com.au"]',
    JSON.stringify(["docked.com.au", "www.docked.com.au", primary, ...aliases]),
  ],
]);
const native = await isolated("native-navigation.ts", [
  website,
  ["docked\\.com\\.au", "dynastydeck\\.com"],
  [
    '!url.hostname.endsWith(".docked.com.au") &&',
    '!url.hostname.endsWith(".docked.com.au") &&\n    !url.hostname.endsWith(".dynastydeck.com") &&\n    url.hostname !== "dynastydeck.com" &&\n    !url.hostname.endsWith(".dynastydeck.com.au") &&\n    url.hostname !== "dynastydeck.com.au" &&',
  ],
]);
const invite = await isolated("auth-invitation.ts", [website]);
const env = {
  APP_ENV: "production",
  SUPABASE_ENV: "production",
  AUTH_EMAIL_ENABLED: "true",
  DOCKED_AUTH_INVITES_READY: "true",
  NEXT_PUBLIC_SUPABASE_URL:
    "https://" +
    JSON.parse(read("config/hosted-production.json")).supabaseProjectRef +
    ".supabase.co",
};
const verification = "/auth/verify?type=signup&token_hash=" + "a".repeat(32);
const rejected = [
  before,
  ...aliases.map((h) => "https://" + h),
  "https://staff.docked.com.au",
  after + ".example.org",
  "http://" + primary,
  after + ":8443",
  "https://other." + primary,
];
for (const SITE_URL of [after, ...rejected]) {
  const eligible = SITE_URL === after;
  assert.equal(productionOriginBound({ SITE_URL }, {}), SITE_URL === before);
  assert.equal(host.productionOriginBound({ SITE_URL }, {}), eligible);
  assert.equal(
    invite.productionInvitationsEnabled({ ...env, SITE_URL }),
    eligible,
  );
  assert.equal(
    native.iosVerificationPath(SITE_URL + verification, after),
    eligible ? verification : null,
  );
  assert.equal(
    native.iosVerificationPath(after + verification, SITE_URL),
    eligible ? verification : null,
  );
}
for (const domain of [primary, ...aliases, "docked.com.au"]) {
  const SITE_URL = "https://" + domain;
  assert.equal(host.productionDeploymentRequested({ SITE_URL }, {}), true);
  assert.equal(
    native.nativeDeepLink(SITE_URL + "/fantasy/cards", SITE_URL),
    null,
  );
}
assert.equal(native.nativeDeepLink("docked://fantasy/cards"), "/fantasy/cards");
assert.equal(
  invite.productionInvitationsEnabled({
    ...env,
    SITE_URL: after,
    AUTH_EMAIL_ENABLED: "false",
  }),
  false,
);
const status = {
  scope: "Local rehearsal only. Keep old builds on the existing origin.",
  primary,
  aliases,
  rejectedByFutureHost: rejected,
  existingHostUnchanged: true,
  outstanding: [
    "Real TLS and DNS",
    "Approved per-host bindings and old app compatibility",
    "Real callbacks, mail delivery, billing and signed device testing",
  ],
};
writeFileSync(join(dir, "rehearsal.json"), JSON.stringify(status, null, 2));
console.log("Verified isolated web, invite and iOS host handling in", dir);
