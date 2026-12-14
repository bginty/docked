/**
 * Offline working proofs. Only fixed, synthetic examples are rendered here.
 * Never feed this script production messages, user input or callback URLs.
 * Nothing from this folder is consumed by app builds or the email worker.
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { authEmailBody } from "../supabase/functions/docked-auth-email/presentation.mjs";
import { invitationMessage } from "../supabase/functions/docked-auth-email/friend-invitation.mjs";

const directory = "tmp/dynasty-deck-preview";
mkdirSync(directory, { recursive: true });
const read = (file) => readFileSync(file, "utf8");
const write = (name, value) => writeFileSync(join(directory, name), value);
const name = "Dynasty Deck";
const upper = name.toUpperCase();
const icon = readFileSync(
  "public/brand/docked/icons/docked-icon-192.png",
).toString("base64");

function sample(id, body) {
  // Disable all links and inline the icon so even opening a proof is offline.
  const html = body
    .replace(/ href="[^"]*"/g, ' aria-disabled="true"')
    .replaceAll(
      "https://docked.com.au/brand/docked/icons/docked-icon-192.png",
      "data:image/png;base64," + icon,
    )
    .replace(/\bDOCKED\b/g, upper)
    .replace(/\bDocked\b/g, name);
  assert.doesNotMatch(html, /(?:href|src)="(?:mailto:|https?:)|[a-f0-9]{64}/);
  assert.match(html, /Dynasty Deck|DYNASTY DECK/);
  assert.ok(html.includes("support@docked.com.au"));
  assert.ok(html.includes("Ginty United Investments Pty Ltd"));
  const policy =
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'\">";
  const banner =
    '<div style="background:#e6f4ff;color:#123453;padding:12px;text-align:center;font:14px Arial,sans-serif">Working preview · Links disabled · Existing operator and contact details retained</div>';
  write(
    id + ".html",
    html.includes("<head>")
      ? html
          .replace("<head>", "<head>" + policy)
          .replace(/<body[^>]*>/, "$&" + banner)
      : '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
          policy +
          '<meta name="viewport" content="width=device-width,initial-scale=1"><title>Dynasty Deck invitation</title></head><body>' +
          banner +
          html +
          "</body></html>",
  );
}

const subjects = {
  signup: "Verify your Dynasty Deck email",
  recovery: "Reset your Dynasty Deck password",
  magiclink: "Sign in to Dynasty Deck",
  email_change: "Confirm your Dynasty Deck email change",
  invite: "Your Dynasty Deck invitation",
};
for (const [action, subject] of Object.entries(subjects)) {
  sample(
    action,
    authEmailBody(action, subject, "https://preview.invalid/example").content,
  );
}
for (const customerOnly of [false, true]) {
  const invitation = invitationMessage({
    token: "a".repeat(64),
    stop: "b".repeat(64),
    sport: "afl",
    code: "EXAMPLE-2026",
    email: "recipient@example.invalid",
    customerOnly,
  });
  sample(
    customerOnly ? "owner-referral" : "member-referral",
    invitation.body.content,
  );
}

// Propose only display strings. A source change fails loudly for review.
function proof(source, output, edits) {
  const original = read(source);
  let text = original;
  for (const [from, to] of edits) {
    assert.equal(
      text.split(from).length,
      2,
      "Review changed label in " + source,
    );
    text = text.replace(from, to);
  }
  assert.equal(text.replaceAll(name, "Docked"), original);
  write(output, text);
}
proof("ios/App/App/Info.plist", "Info.plist.preview", [
  ["<string>Docked</string>", "<string>Dynasty Deck</string>"],
  ["for a Docked profile", "for a Dynasty Deck profile"],
  ["in your Docked profile", "in your Dynasty Deck profile"],
]);
proof(
  "android/app/src/main/res/values/strings.xml",
  "strings.xml.preview",
  ["app_name", "title_activity_main"].map((key) => [
    'name="' + key + '">Docked</string>',
    'name="' + key + '">Dynasty Deck</string>',
  ]),
);
proof(
  "capacitor.config.ts",
  "capacitor.config.ts.preview",
  ["", " Beta", " Preview"].map((suffix) => [
    '"Docked' + suffix + '"',
    '"' + name + suffix + '"',
  ]),
);
write(
  "store-copy.json",
  JSON.stringify(
    {
      status: "Draft for review. Existing app listings only.",
      name,
      subtitle: "Fantasy sports cards",
      shortDescription:
        "Collect player cards, build fantasy teams and trade with other sports fans.",
      description:
        "Play Aussie Rules, Rugby League and American Football in Dynasty Deck. Open packs, build a team for each sport and follow your round and season results. Trade eligible cards in the Marketplace and talk sport in the Lounge.",
      transition:
        "Docked Fantasy is becoming Dynasty Deck. Keep using your existing account. Your cards, teams and credit balance stay with you.",
    },
    null,
    2,
  ),
);
console.log(
  "Created seven offline email proofs, three native label drafts and store copy in " +
    directory,
);
