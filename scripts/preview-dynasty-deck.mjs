/**
 * Offline working proofs. Only fixed, synthetic examples are rendered here.
 * Never feed this script production messages, user input or callback URLs.
 * Nothing from this folder is consumed by app builds or the email worker.
 */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { stage } from "./stage-dynasty-deck.mjs";

// Render the exact staged modules. Never transform a delivered message.
const futureOperator = process.argv.includes("--future-operator");
const candidates = stage(undefined, { futureOperator });
const stagedMail = (file) =>
  import(
    pathToFileURL(
      join(
        candidates,
        "email",
        "b",
        "supabase/functions/docked-auth-email",
        file,
      ),
    ).href
  );
const { messagesFor } = await stagedMail("mail.mjs");
const { invitationMessage } = await stagedMail("friend-invitation.mjs");

const directory = futureOperator
  ? "tmp/dynasty-deck-preview/future-operator"
  : "tmp/dynasty-deck-preview";
mkdirSync(directory, { recursive: true });
const read = (file) => readFileSync(file, "utf8");
const write = (name, value) => writeFileSync(join(directory, name), value);
const name = "Dynasty Deck";
const icon = readFileSync(
  "public/brand/docked/icons/docked-icon-192.png",
).toString("base64");

function sample(id, body) {
  // Disable all links and inline the icon so even opening a proof is offline.
  const html = body
    .replace(/ href="[^"]*"/g, ' aria-disabled="true"')
    .replace(/>https:\/\/[^<]+<\/a>/g, ">Example link disabled</a>")
    .replaceAll(
      (futureOperator ? "https://dynastydeck.com" : "https://docked.com.au") +
        "/brand/docked/icons/docked-icon-192.png",
      "data:image/png;base64," + icon,
    );
  assert.doesNotMatch(html, /(?:href|src)="(?:mailto:|https?:)|[a-f0-9]{64}/);
  assert.match(html, /Dynasty Deck|DYNASTY DECK/);
  assert.ok(
    html.includes(
      futureOperator ? "support@dynastydeck.com" : "support@docked.com.au",
    ),
  );
  assert.ok(
    html.includes(
      futureOperator
        ? "Dynasty Deck Pty Ltd · ABN 74 705 005 830"
        : "Ginty United Investments Pty Ltd",
    ),
  );
  if (futureOperator)
    assert.doesNotMatch(html, /docked\.com\.au|Ginty United|78 606 187 106/);
  const policy =
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'\">";
  const banner = futureOperator
    ? '<div style="background:#e6f4ff;color:#123453;padding:12px;text-align:center;font:14px Arial,sans-serif">Private draft · Future operator · Links disabled</div>'
    : '<div style="background:#e6f4ff;color:#123453;padding:12px;text-align:center;font:14px Arial,sans-serif">Working preview · Links disabled · Existing operator and contact details retained</div>';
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

for (const action of [
  "signup",
  "recovery",
  "magiclink",
  "email_change",
  "invite",
]) {
  const messages = messagesFor(
    {
      user: {
        email: "recipient@example.invalid",
        new_email: "second@example.invalid",
      },
      email_data: {
        email_action_type: action,
        site_url: "https://docked.com.au",
        redirect_to: "https://docked.com.au/auth/callback",
        token_hash: "a".repeat(64),
        token_hash_new: "b".repeat(64),
      },
    },
    { allowInvites: true },
  );
  const { body, subject } = messages[0];
  assert.ok(subject.includes(name));
  sample(action, body.content);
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

for (const [source, output] of [
  ["ios/App/App/Info.plist", "Info.plist.preview"],
  ["android/app/src/main/res/values/strings.xml", "strings.xml.preview"],
  ["capacitor.config.ts", "capacitor.config.ts.preview"],
])
  write(output, read(join(candidates, "mobile", "b", source)));
console.log("Checked forward and reverse changes in", candidates);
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
        "Docked Fantasy is becoming Dynasty Deck. Docked Credits will be called Dynasty Credits. Keep using your existing account. Your cards, teams and credit balance stay with you.",
    },
    null,
    2,
  ),
);
console.log(
  "Created seven offline email proofs, three native label drafts and store copy in " +
    directory,
);
