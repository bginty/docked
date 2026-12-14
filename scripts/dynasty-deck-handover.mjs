// Local review material. Never read a deployed environment or change a policy,
// redirect, provider account, auth worker or operator record from this script.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { stage } from "./stage-dynasty-deck.mjs";

const read = (file) => readFileSync(file, "utf8");
const json = (file) => JSON.parse(read(file));
const details = {
  registeredName: null,
  abn: null,
  acn: null,
  effectiveDate: null,
  publicContact: null,
  proposedSupportAddress: null,
  accountAndCreditOperator: null,
  competitionSponsor: null,
};
function operatorDraft(input) {
  assert.ok(input && typeof input === "object" && !Array.isArray(input));
  const fields = { ...details };
  for (const [key, value] of Object.entries(input)) {
    assert.ok(
      Object.hasOwn(fields, key),
      "Use only the public company fields in company-template.json",
    );
    if (value === null) continue;
    assert.ok(
      typeof value === "string" &&
        value.trim() &&
        value.length <= 220 &&
        !/[\r\n<>]/.test(value),
      "Check " + key,
    );
    fields[key] = value.trim();
  }
  if (fields.abn)
    assert.match(
      fields.abn.replaceAll(" ", ""),
      /^\d{11}$/,
      "Check the ABN format",
    );
  if (fields.acn)
    assert.match(
      fields.acn.replaceAll(" ", ""),
      /^\d{9}$/,
      "Check the ACN format",
    );
  if (fields.proposedSupportAddress)
    assert.match(fields.proposedSupportAddress, /^[^@\s]+@[^@\s]+\.[^@\s]+$/);
  if (fields.effectiveDate) {
    assert.match(fields.effectiveDate, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(
      new Date(fields.effectiveDate).toISOString().slice(0, 10),
      fields.effectiveDate,
    );
  }
  return fields;
}

export function handover(dir, input = {}) {
  const company = operatorDraft(input);
  const domains = json("config/dynasty-deck-domains.json");
  const legacy = json("config/hosted-production.json").origin;
  const primary = "https://" + domains.primary;
  assert.equal(legacy, "https://docked.com.au");
  assert.equal(primary, "https://dynastydeck.com");
  const provider = read("config/supabase-production/config.toml");
  const callbacks = [
    ...provider.matchAll(
      /^\s*"(https:\/\/docked\.com\.au\/auth\/callback[^"]*)",?\s*$/gm,
    ),
  ].map((match) => match[1]);
  const paths = [
    "",
    "?next=/app/verified",
    "?next=/reset-password",
    "?next=/app/reset-password",
  ].map((s) => "/auth/callback" + s);
  assert.deepEqual(
    callbacks,
    paths.map((path) => legacy + path),
  );
  const write = (file, obj) =>
    writeFileSync(join(dir, file), JSON.stringify(obj, null, 2) + "\n");
  const redirects = {
    status:
      "Review only. Merge with the verified live list. Never apply the entire local provider configuration.",
    primary,
    aliases: domains.aliases,
    keep: callbacks,
    proposed: paths.map((path) => primary + path),
  };
  write("callback-plan.json", redirects);
  // A future-host-only fixture. It has no sender configuration, and it isn't in
  // the email release patch. Model a separate host binding without merging trust.
  const worker = read(
    join(dir, "email", "b", "supabase/functions/docked-auth-email/mail.mjs"),
  );
  const current =
    'const origins = [\n  "https://docked-production.netlify.app",\n  "https://docked.com.au",\n];';
  assert.equal(
    worker.split(current).length,
    2,
    "Recheck mail callback handling",
  );
  const fixture = worker
    .replace(current, "const origins = [" + JSON.stringify(primary) + "];")
    .replace(
      'from "./presentation.mjs"',
      'from "./email/b/supabase/functions/docked-auth-email/presentation.mjs"',
    );
  writeFileSync(
    join(dir, "future-host.fixture.mjs"),
    "// Local callback rehearsal only. Never deploy.\n" + fixture,
  );

  const policy = json("config/launch-policy-content.json");
  write("company-template.json", details);
  const operator =
    company.registeredName && company.abn
      ? company.registeredName + " · ABN " + company.abn
      : null;
  const review = {
    status:
      "Private draft only. Verify the operator, scope, effective date and approved copy before release.",
    currentOperator: policy.operator,
    proposedCompany: company,
    proposedCompanyLine: operator,
    outstanding: Object.keys(company).filter((key) => company[key] === null),
    policyDocuments: policy.documents.map((doc) => ({
      id: doc.id,
      title: doc.title,
      currentVersion: doc.version || policy.version,
    })),
    reviewSeparately: {
      accountOperator: [
        "Existing customer accounts, wallet balances, refunds, withdrawals, data and support",
        "Future terms, privacy, retention, consent and purchase screens",
      ],
      promotionSponsor: [
        "src/app/rewards/page.tsx",
        "src/app/rewards/round-one-2027/page.tsx",
      ],
      communication: [
        "Customer mail footer and reply address",
        "Sending and receiving domains",
        "Store listing and receipt contact information",
      ],
      keep: [
        "Existing receipts and accepted policy versions",
        "Historical promotions and sponsor records",
        "App identifiers, links, product IDs and entitlement history",
      ],
    },
  };
  write("operator-review.json", review);
  return { redirects, review };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const dir = stage();
  const { review } = handover(
    dir,
    process.argv[2] ? json(process.argv[2]) : {},
  );
  console.log("Prepared offline review in", dir);
  console.log(
    "Pending company details:",
    review.outstanding.join(", ") || "None missing. Approval still required.",
  );
}
