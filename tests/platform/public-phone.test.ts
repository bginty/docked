import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizedPhone,
  phoneDeliveryReady,
  verifiedPhone,
} from "../../src/core/public-phone";
import { mfaDestination } from "../../src/core/mfa-flow";
import { nativeDeepLink } from "../../src/core/native-navigation";
test("phone evidence must come from confirmed Auth fields, never a typed number", () => {
  assert.equal(verifiedPhone({ phone: "61400000001" }), false);
  assert.equal(
    verifiedPhone(
      { phone: "61400000001", phone_confirmed_at: "2026-01-01T00:00:00Z" },
      Date.parse("2026-02-01"),
    ),
    true,
  );
  assert.equal(
    verifiedPhone({ phone: "61400000001", phone_confirmed_at: "2099-01-01" }),
    false,
  );
  assert.equal(
    verifiedPhone({ phone: "invalid", phone_confirmed_at: "2026-01-01" }),
    false,
  );
  assert.equal(
    verifiedPhone({
      phone: "+61 0400 000 001",
      phone_confirmed_at: "2026-01-01",
    }),
    false,
  );
});
test("local, international and international-with-local-zero inputs use the same SMS destination", () => {
  for (const input of [
    "0400 000 001",
    "+61400000001",
    "61400000001",
    "+61 (400) 000-001",
    "+61 0400 000 001",
    "+610400000001",
    "+61 (0)400 000 001",
    "+61\u00a0400\u202f000\u202f001",
  ]) {
    assert.equal(normalizedPhone(input), "+61400000001");
  }
  for (const invalid of [
    "+61",
    "+61 00400 000 001",
    "+61+61400000001",
    "+610290000000",
    "+61290000000",
    "+14155550123",
    "04abc00001",
    "040000000",
    "+614000000001",
    "tel:+61400000001",
  ]) {
    assert.throws(() => normalizedPhone(invalid));
    assert.equal(
      verifiedPhone({ phone: invalid, phone_confirmed_at: "2026-01-01" }),
      false,
    );
  }
});
test("SMS cannot send before public/OTP/policy configuration; beta unchanged", () => {
  const env = {
    DOCKED_PUBLIC_CUSTOMERS: "true",
    DOCKED_PUBLIC_PHONE_OTP: "true",
    DOCKED_PUBLIC_PHONE_POLICY_REFERENCE: "Approved isolated policy reference",
  };
  assert.equal(phoneDeliveryReady(env), true);
  for (const key of Object.keys(env))
    assert.equal(phoneDeliveryReady({ ...env, [key]: "" }), false);
  assert.equal(
    phoneDeliveryReady({ ...env, DOCKED_BETA_STAGING: "true" }),
    false,
  );
  assert.equal(mfaDestination("/app/verify-phone"), "/app/verify-phone");
  assert.equal(
    nativeDeepLink("docked://app/verify-phone"),
    "/app/verify-phone",
  );
});
