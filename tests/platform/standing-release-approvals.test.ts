import assert from "node:assert/strict";
import test from "node:test";
import { assertCommercialApproval, commercialPolicyVersion, standingAppleCreditSales, standingGoogleCreditSales } from "../../src/core/commercial-billing";
import { eligible } from "../../src/core/policy";

const references = Object.fromEntries([
  "owner", "legal", "googlePlay", "privacy", "retention", "refundRecovery", "playerRights", "supplyReconciliation",
].map(key => [key, "fixture approval"]));
const control = {
  environment: "commercial" as const,
  policy_version: commercialPolicyVersion,
  approvals: { ...references, validUntil: "2026-01-01", withdrawals: false, prizes: false, paidEntry: false, nba: false },
};

test("Apple checkout requires its own four-product approval and honours revocation", () => {
  const check = (overrides: Record<string, unknown>) =>
    assertCommercialApproval({ ...control, approvals: { ...control.approvals, ...overrides } }, "commercial", "appleCreditSalesValidUntil");
  assert.throws(() => check({ validUntil: "2099-01-01" }));
  assert.throws(() => check({ appleCreditSales: standingGoogleCreditSales }));
  assert.doesNotThrow(() => check({ appleCreditSales: standingAppleCreditSales }));
  assert.throws(() => check({ appleCreditSales: "revoked", appleCreditSalesValidUntil: "2099-01-01" }));
  assert.throws(() => check({ appleCreditSales: standingAppleCreditSales, refundRecovery: "" }));
});

test("ongoing regional rules preserve age, state, features, revocation and finite review dates", () => {
  const policy = { country: "AU", state: "VIC", effectiveFrom: "2026-11-01", effectiveTo: "infinity", reviewAt: "infinity",
    approved: true, minimumAge: 18, features: ["community_social"], operators: [], evidence: "fixture", version: "fixture" };
  const location = { country: "AU", state: "VIC", ageAttested: true };
  const check = (p = policy, member = location, feature = "community_social") => eligible(p, member, feature, "2027-03-01");
  assert.equal(check(), true);
  assert.equal(check({ ...policy, reviewAt: "2026-12-06" }), false);
  assert.equal(check({ ...policy, effectiveTo: "2027-02-04" }), false);
  assert.equal(check({ ...policy, reviewAt: "invalid" }), false);
  assert.equal(check({ ...policy, approved: false }), false);
  assert.equal(check(policy, { ...location, ageAttested: false }), false);
  assert.equal(check(policy, { ...location, state: "NSW" }), false);
  assert.equal(check(policy, location, "paid_entry"), false);
});
