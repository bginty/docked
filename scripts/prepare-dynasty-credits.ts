/**
 * Generate private, unsigned copy only. No network, account reads, writes to
 * policy sources, store submissions or change to approved billing catalogues.
 */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  googleProductsWith500,
  appleProductsWithHighValue,
} from "../src/core/commercial-billing";
import { commercialPackOffers } from "../src/core/paid-pack-catalogue";
import {
  creditName,
  supportAddress,
  dynastyDeckPreview,
} from "../src/brand/customer-brand";
import policies from "../config/launch-policy-content.json";

assert.ok(dynastyDeckPreview, "Run in the isolated Dynasty Deck preview only");
assert.equal(creditName, "Dynasty Credits");
const dir = join("tmp", "dynasty-deck-preview", "future-operator");
mkdirSync(dir, { recursive: true });
const company: Record<string, string | null> = JSON.parse(
  readFileSync(process.argv[2], "utf8"),
);
assert.equal(company.registeredName, "DYNASTY DECK PTY LTD");
assert.equal(company.accountAndCreditOperator, company.registeredName);
assert.equal(company.competitionSponsor, company.registeredName);
assert.equal(company.proposedSupportAddress, supportAddress);
assert.equal(company.abn, "74 705 005 830");
assert.equal(company.acn, company.abn.slice(3));
const save = (name: string, data: string) =>
  writeFileSync(join(dir, name), data);
const fmt = (n: number) => n.toLocaleString("en-AU");
const tiers = [700, 1900, 4900, 9900, 25000, 50000];
const sheets = [
  ["Apple", appleProductsWithHighValue],
  ["Google Play", googleProductsWith500],
] as const;
const rows: string[][] = [];
for (const [store, products] of sheets) {
  const ordered = [...products].sort((a, b) => a.credits - b.credits);
  assert.deepEqual(
    ordered.map((p) => p.credits),
    tiers,
  );
  for (const { id, credits, audCents } of ordered) {
    assert.equal(audCents, credits);
    assert.equal(
      id,
      store === "Apple"
        ? `au.com.docked.credits${credits}.v1`
        : `docked_credits_${credits}_v1`,
    );
    const title: string = `${fmt(credits)} ${creditName}`;
    const desc = `${fmt(credits)} credits to spend in Dynasty Deck.`;
    assert.ok(title.length <= 30 && desc.length <= 55);
    rows.push([
      store,
      "en-AU",
      id,
      String(credits),
      (audCents / 100).toFixed(2),
      title,
      desc,
    ]);
  }
}
const header = [
  "Store",
  "Locale",
  "Existing product ID",
  "Credits",
  "Current catalogue AUD",
  "Proposed display name",
  "Proposed description",
];
save(
  "store-products.csv",
  [header, ...rows]
    .map((row) =>
      row.map((field) => '"' + field.replaceAll('"', '""') + '"').join(","),
    )
    .join("\r\n") + "\r\n",
);
const table = tiers
  .map((n) => `| A$${n / 100} | ${fmt(n)} ${creditName} |`)
  .join("\n");
save(
  "store-copy.md",
  `# Dynasty Deck · Store review

Private draft for the existing iOS and Android listings. No products have been submitted.

**Display name**  Dynasty Deck

**Apple subtitle**  Fantasy sports cards

**Google Play short description**  Collect player cards, build fantasy teams and trade with other sports fans.

**What's new**  Docked Fantasy is now Dynasty Deck. Your Docked Credits are now called Dynasty Credits. Your balance, cards, teams and unopened packs stay with your existing account. Sign in as usual.

**Description**

Collect player cards and pick a team for Aussie Rules, Rugby League and American Football.

Open your free daily Core pack in each sport. Flip a card to see the player’s stats, then build a Core, Traditional or All Star team. Check Play for open rounds, lock times and results. See the prizes and eligibility for your competition before entering.

Trade eligible cards in the Marketplace, make offers and catch up with other fans in the Lounge. You can buy Dynasty Credits in the app. Check the price, number of cards and rarity chances before buying a pack.

For eligible Australian members aged 18 and over. A verified email address and Australian mobile are required for public account features. Purchases are optional. Pack contents are random. Cards have no guaranteed resale value. Dynasty Deck is independent of the leagues, clubs and players featured.

| Australian catalogue | Proposed name |
| --- | --- |
${table}

**Review before submission**  Check the existing seller accounts, release availability, disclosures, screenshots and displayed storefront prices. Retain the original IDs in store-products.csv. Confirm contact, privacy, refund and deletion pages work on the new host before changing listing URLs. Keep the existing native bundle IDs, app signing, receipts, products and links.
`,
);

const packs = (type: "STANDARD" | "PREMIUM") =>
  [1, 3, 9]
    .map((count) => {
      const offer = commercialPackOffers.find(
        (o) => o.type === type && o.cards === count,
      );
      assert.ok(offer);
      return `${count} ${count === 1 ? "card" : "cards"} for ${fmt(offer.priceCredits)}`;
    })
    .join(", ");
const old = policies.operator;
assert.equal(old, "Ginty United Investments Pty Ltd · ABN 78 606 187 106");
const entity = `Dynasty Deck Pty Ltd · ABN ${company.abn} · ACN ${company.acn}`;
const contact = supportAddress;
const effective = "[approved effective date]";
const continuity = `From ${effective}, Dynasty Deck Pty Ltd (ABN ${company.abn}) will operate the service previously operated by Ginty United Investments Pty Ltd (ABN 78 606 187 106). Your existing account, cards, packs, teams, balances and transaction history stay with you. Docked Credits will be called Dynasty Credits. Each existing credit remains one credit. You do not need to register again or transfer your balance. Contact ${contact} about an existing purchase, withdrawal, referral or prize.`;
const replacements = new Map<string, string>([
  [
    "privacy/Who we are",
    `${continuity}\n\nDynasty Deck Pty Ltd will be responsible for the account and service information described here. Contact ${contact} to request access, correction or deletion, raise a complaint or ask about this change.`,
  ],
  [
    "privacy/Purchases",
    `Apple or Google processes the payment and handles your payment method. Dynasty Deck uses purchase references, transaction and product identifiers, your account link, region, amounts, fulfilment status and refund information to verify purchases, deliver credits and resolve issues. We do not receive your full payment card number. Purchase references are private. Apple and Google process information under their own privacy policies.`,
  ],
  [
    "refund-policy/Current availability",
    `Eligible Australian members aged 18 or over with a verified email and Australian mobile can buy Dynasty Credits through the App Store or Google Play where available. The store shows the Australian price and number of credits before confirmation. Purchased credits are for in-app spending. Test orders and balances remain separate. Paid competition entry is unavailable.`,
  ],
  [
    "refund-policy/Requesting help or a refund",
    `For an App Store purchase, use reportaproblem.apple.com with the Apple Account used at checkout. For Google Play, use Google Play’s purchase support. For missing or incorrect credits, contact ${contact} with the order reference, amount and approximate time. Keep passwords, verification codes and payment details private. Opening a pack does not remove consumer rights or remedies that cannot be excluded.`,
  ],
]);
const additions = [
  "# Dynasty Deck · Proposed notices",
  "PRIVATE REVIEW ONLY. No effective date, consent version or release has been assigned. Retain every existing acceptance and the previous text. Verify the handover, privacy arrangements, campaign obligations, refunds and any notice or fresh acceptance needed with your advisers before release.",
  entity,
  "## Change of operator and credit name",
  continuity,
  "## Referral and competition sponsor",
  `For promotions starting under the new operator from ${effective}, the sponsor is Dynasty Deck Pty Ltd, ABN ${company.abn}. For eligibility, dates or prize enquiries contact ${contact}. Apple has no involvement in these promotions.`,
  "Review current campaigns separately. Keep the sponsor and rules recorded for each historical promotion. Confirm the arrangements for outstanding prizes before changing any active notice.",
];
const used = new Set<string>();
for (const doc of policies.documents) {
  additions.push(
    `## ${doc.title}\n\nProposed revision of ${doc.version ?? policies.version} · /${doc.id}`,
  );
  if (doc.id === "commercial-policy") additions.push(continuity);
  for (const s of doc.sections) {
    const key = doc.id + "/" + s.title;
    let text: string = s.text
      .replaceAll("support@docked.com.au", contact)
      .replaceAll(
        "https://docked.com.au/account-deletion",
        "https://dynastydeck.com/account-deletion",
      )
      .replaceAll("Docked Credits", creditName)
      .replaceAll("Docked", "Dynasty Deck")
      .replaceAll(
        "Gridiron, Footy and Rugby",
        "American Football, Aussie Rules and Rugby League",
      );
    if (replacements.has(key)) {
      used.add(key);
      text = replacements.get(key)!;
    }
    if (key === "refund-policy/Credit packages and pack contents") {
      const odds: number = text.indexOf("For each Standard card slot");
      assert.ok(odds > 0);
      text =
        `Australian top-ups through Apple or Google are ${tiers.map((n) => "A$" + n / 100 + " for " + fmt(n)).join(", ")} Dynasty Credits. Prices include GST. Check the amount and price shown in the store before confirming. No bonus credits are included. Buying credits does not open a pack.\n\nPack prices in Dynasty Credits for American Football, Aussie Rules and Rugby League\n\n- Standard — ${packs("STANDARD")}.\n- Premium — ${packs("PREMIUM")}.\n\nA 9-card pack delivers nine permanent digital cards in one successful fulfilment. Review the sport, card count, price and balance before you confirm.\n\n` +
        text.slice(odds);
    }
    if (key === "refund-policy/Payment and refund safety")
      text = text.replace(
        "When Google confirms a refund or revocation",
        "When the store confirms a full refund or revocation",
      );
    if (key === "commercial-policy/Gameplay and collections") {
      const preserve: number = text.indexOf("Card ownership does not");
      assert.ok(preserve > 0);
      text =
        "Play shows the competitions available in your sport. Core teams use Core cards. Traditional teams have a salary cap. All Star teams have no salary cap. For American Football, scoring starts from Round 13 of the 2026 competition. Check the selected round for lock times and result status. Check Prizes for eligible places and rewards. Availability varies by sport and round. " +
        text.slice(preserve);
    }
    if (key === "commercial-policy/Rights and service restrictions")
      text = text.replace(
        "NBA, real scored competitions, paid entry and competition prizes remain unavailable unless separately reviewed and released.",
        "NBA and paid competition entry are unavailable. Each competition has its own eligibility rules and prize schedule.",
      );
    if (key === "commercial-policy/Clean commercial starting position")
      text =
        "This section covers the earlier end of the test programme. It does not require current commercial members to register again. " +
        text.replace(
          "Ordinary beta customers re-register themselves; retained Owners also start commercial participation at zero.",
          "At the original commercial launch, beta customers registered again and retained owners started commercial participation at zero.",
        );
    additions.push("### " + s.title, text);
  }
}
assert.equal(used.size, replacements.size);
const copy = additions.join("\n\n") + "\n";
assert.doesNotMatch(
  copy,
  /support@docked|six competition entries|only authorised Google Play TEST|Gridiron, Footy|until commercial launch approval/i,
);
assert.match(copy, /4,900/);
save("proposed-notices.md", copy);
console.log(
  rows.length,
  "store labels.",
  policies.documents.length,
  "policy drafts. Output in",
  dir,
);
