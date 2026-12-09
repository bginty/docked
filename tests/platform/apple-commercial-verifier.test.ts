import test from "node:test";
import assert from "node:assert/strict";
import {
  Environment,
  SignedDataVerifier,
  type JWSTransactionDecodedPayload,
} from "@apple/app-store-server-library";
import { X509Certificate } from "node:crypto";
import trust from "../../config/apple-store-trust.json";
import {
  appleCommercialReceipt,
  AppleCommercialVerifier,
} from "../../src/server/apple-commercial-verifier";
import { commercialReceiptKey } from "../../src/server/commercial-ledger";
import config from "../../config/mobile-store-release.json";

const memberBinding = "2a926f8a-b992-8088-987a-9358c1632772";
const issued = Date.UTC(2025, 1, 20);
const txn: JWSTransactionDecodedPayload = {
  bundleId: config.appleBundleId,
  transactionId: "123456789",
  appAccountToken: memberBinding,
  productId: "au.com.docked.credits700.v1",
  environment: Environment.PRODUCTION,
  currency: "AUD",
  storefront: "AUS",
  price: 7000,
  quantity: 1,
  type: "Consumable",
  inAppOwnershipType: "PURCHASED",
  purchaseDate: issued,
  signedDate: issued + 300,
};
test("Apple production receipt binds exact credit product, AUD milliunits, member and provider", () => {
  for (const units of [700, 1900, 4900, 9900, 25000, 50000]) {
    const r = appleCommercialReceipt(
      {
        ...txn,
        productId: `au.com.docked.credits${units}.v1`,
        price: units * 10,
      },
      memberBinding,
    );
    assert.equal(r.grossCents, units);
    assert.equal(r.product.credits, units);
    assert.equal(r.state, "PURCHASED");
    assert.equal(r.key, commercialReceiptKey("apple", txn.transactionId!));
    assert.notEqual(r.key, commercialReceiptKey("google", txn.transactionId!));
  }
  for (const change of [
    { environment: Environment.SANDBOX },
    { bundleId: "other" },
    { appAccountToken: "00000000-0000-4000-8000-000000000000" },
    { quantity: 2 },
    { productId: "docked_google" },
    { storefront: "USA" },
    { currency: "USD" },
    { price: 1.5 },
    { type: "Auto-Renewable Subscription" },
    { inAppOwnershipType: "FAMILY_SHARED" },
    { signedDate: 0 },
  ])
    assert.throws(() =>
      appleCommercialReceipt({ ...txn, ...change }, memberBinding),
    );
  assert.equal(
    appleCommercialReceipt({ ...txn, price: 6000 }, memberBinding).state,
    "REVIEW",
  );
});
test("revocations use signed refund evidence and block ambiguous or partial adjustments", () => {
  const revoked = { ...txn, revocationDate: issued + 50 };
  const full = appleCommercialReceipt(
    { ...revoked, revocationType: "REFUND_FULL", revocationPercentage: 100000 },
    memberBinding,
  );
  assert.equal(full.state, "REVOKED");
  assert.equal(full.refundedCents, 700);
  const partial = appleCommercialReceipt(
    {
      ...revoked,
      revocationType: "REFUND_PRORATED",
      revocationPercentage: 40000,
    },
    memberBinding,
  );
  assert.equal(partial.state, "REVIEW");
  assert.equal(partial.refundedCents, 280);
  for (const change of [
    {},
    { revocationType: "FAMILY_REVOKE" },
    { revocationType: "REFUND_FULL", revocationPercentage: 40000 },
    { revocationType: "REFUND_PRORATED", revocationPercentage: 67932 },
  ]) {
    const r = appleCommercialReceipt({ ...revoked, ...change }, memberBinding);
    assert.equal(r.state, "REVIEW");
    assert.equal(r.refundedCents, 0);
  }
});
test("server readback rejects outage/substitution and sees refunds after the client purchase", async () => {
  let latest = { ...txn };
  let offline = false;
  const decoder = {
    verifyAndDecodeTransaction: async (s: string) =>
      s === "original" ? txn : latest,
    verifyAndDecodeNotification: async () => ({}),
  };
  const verifier = new AppleCommercialVerifier(
    decoder,
    {
      getTransactionInfo: async () => {
        if (offline) throw Error("provider unavailable");
        return { signedTransactionInfo: "latest" };
      },
    },
    42,
  );
  latest = {
    ...txn,
    revocationDate: issued + 200,
    revocationType: "REFUND_FULL",
  };
  assert.equal(
    (await verifier.verify("original", memberBinding)).state,
    "REVOKED",
  );
  latest = { ...txn, transactionId: "55" };
  await assert.rejects(verifier.verify("original", memberBinding));
  latest = { ...txn, signedDate: issued };
  await assert.rejects(verifier.verify("original", memberBinding));
  offline = true;
  await assert.rejects(verifier.verify("original", memberBinding));
});
test("signed production notices are app and environment bound; REAL Apple library rejects an unsigned payload", async () => {
  const notice = {
    version: "2.0",
    notificationType: "REFUND",
    notificationUUID: "29381e17-557b-4ef4-a376-fa775f411d28",
    signedDate: issued + 400,
    data: {
      bundleId: config.appleBundleId,
      appAppleId: 42,
      environment: Environment.PRODUCTION,
      signedTransactionInfo: "nested",
    },
  };
  const decoder = {
    verifyAndDecodeNotification: async () => notice,
    verifyAndDecodeTransaction: async () => txn,
  };
  const v = new AppleCommercialVerifier(
    decoder,
    { getTransactionInfo: async () => ({}) },
    42,
  );
  assert.equal(
    (await v.notification("outer")).transactionId,
    txn.transactionId,
  );
  notice.data.appAppleId = 43;
  await assert.rejects(v.notification("outer"));
  notice.data.appAppleId = 42;
  notice.data.environment = Environment.SANDBOX;
  await assert.rejects(v.notification("outer"));
  const root = new X509Certificate(trust.certificate);
  assert.equal(
    root.fingerprint256.replace(/:/g, "").toLowerCase(),
    "63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179",
  );
  const signed = new SignedDataVerifier(
    [root.raw],
    true,
    Environment.PRODUCTION,
    config.appleBundleId,
    42,
  );
  const actual = new AppleCommercialVerifier(
    signed,
    {
      getTransactionInfo: async () => {
        throw Error("unexpected");
      },
    },
    42,
  );
  await assert.rejects(actual.notification("invalid"));
  await assert.rejects(actual.verify("invalid", memberBinding));
});
