import test from "node:test";
import assert from "node:assert/strict";
import {
  assertIsolatedPublicPreview,
  isolatedPreviewReadOnlyIdentity,
  isolatedExternalEmailRecipient,
  isolatedPhoneTestIdentity,
} from "../../src/core/isolated-public-preview.mjs";
import { customerEmailEnabled } from "../../src/core/customer-email-readiness";
import { appleFullPreview } from "../../src/core/apple-review-window";
import { assertDeploymentEnvironment } from "../../src/core/deployment-environment";
import {
  authUiReadiness,
  productionAuthRequestDenial,
} from "../../src/core/auth-readiness";
import { customerOnboardingEnabled } from "../../src/core/customer-onboarding.mjs";
import { phoneDeliveryReady } from "../../src/core/public-phone";
import { config, sameApplicationOrigin } from "../../src/server/config";
import {
  commercialLedgerEnvironment,
  isolatedBillingConfiguration,
  isolatedBillingIdentity,
} from "../../src/core/isolated-billing-acceptance";
import {
  authUsersRelation,
  authSessionsRelation,
} from "../../src/core/auth-relations";
const ref = "bckkllmndoxzpzdqrevb";
test("full Apple pack acceptance requires exact Preview origin, independent role and closed customer checkout", () => {
  const now = Date.now();
  const apple = {
    ...env,
    DOCKED_APPLE_REVIEW_FULL_PREVIEW: "true",
    DOCKED_APPLE_REVIEW_SANDBOX: "true",
    SITE_URL: `https://${env.VERCEL_URL}`,
    DOCKED_APPLE_REVIEW_ORIGIN: `https://${env.VERCEL_URL}`,
    DOCKED_APPLE_REVIEW_MEMBER: "146c619d-b0d3-4185-9ea8-641d5b81ad52",
    DOCKED_APPLE_REVIEW_EMAIL: "test@example.invalid",
    DOCKED_APPLE_REVIEW_START: new Date(now - 1000).toISOString(),
    DOCKED_APPLE_REVIEW_UNTIL: new Date(now + 60000).toISOString(),
    REGISTRATION_ENABLED: "false",
    DOCKED_COMMERCIAL_CHECKOUT: "false",
    DOCKED_APPLE_REVIEW_DATABASE_URL: `postgres://docked_apple_review.${ref}:fixture@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres`,
    DOCKED_COMMERCIAL_DATABASE_URL: `postgres://docked_isolated_commercial.${ref}:fixture@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres`,
  };
  assert.equal(appleFullPreview(apple, now), true);
  const origin = "https://apple-review.docked.com.au";
  const sydney = "xwgsypmskdstvqzvtkpd";
  const review = {
    ...apple,
    NEXT_PUBLIC_SUPABASE_URL: `https://${sydney}.supabase.co`,
    DATABASE_URL: env.DATABASE_URL.replace(ref, sydney),
    DOCKED_COMMERCIAL_DATABASE_URL: apple.DOCKED_COMMERCIAL_DATABASE_URL.replace(ref, sydney),
    DOCKED_APPLE_REVIEW_DATABASE_URL: apple.DOCKED_APPLE_REVIEW_DATABASE_URL.replace(ref, sydney),
    SITE_URL: origin,
    DOCKED_APPLE_REVIEW_ORIGIN: origin,
    VERCEL_DEPLOYMENT_ID: "dpl_a1b2c3d4e5f6a1b2c3d4",
  };
  assert.equal(appleFullPreview(review, now), true);
  assert.equal(commercialLedgerEnvironment(review), "acceptance");
  assert.equal(config(review).siteUrl, origin);
  assert.equal(sameApplicationOrigin(origin, review), true);
  assert.equal(sameApplicationOrigin("https://docked.com.au", review), false);
  for (const changes of [
    { NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL },
    { DATABASE_URL: env.DATABASE_URL },
    { DOCKED_COMMERCIAL_DATABASE_URL: apple.DOCKED_COMMERCIAL_DATABASE_URL },
    { DOCKED_APPLE_REVIEW_DATABASE_URL: apple.DOCKED_APPLE_REVIEW_DATABASE_URL },
    { VERCEL_DEPLOYMENT_ID: "" },
    { VERCEL_ORG_ID: "wrong" },
    { VERCEL_PROJECT_ID: "wrong" },
    { SITE_URL: "https://apple-review.docked.com.au.example.invalid" },
    { DOCKED_APPLE_REVIEW_SANDBOX: "false" },
  ])
    assert.throws(() => appleFullPreview({ ...review, ...changes }, now));
  for (const changes of [
    { VERCEL_ENV: "production" },
    { DOCKED_APPLE_REVIEW_ORIGIN: "https://elsewhere.invalid" },
    { REGISTRATION_ENABLED: "true" },
    { DOCKED_ISOLATED_GOOGLE_TEST: "true" },
    { DOCKED_COMMERCIAL_CHECKOUT: "true" },
    { DOCKED_COMMERCIAL_DATABASE_URL: apple.DOCKED_APPLE_REVIEW_DATABASE_URL },
  ])
    assert.throws(() => appleFullPreview({ ...apple, ...changes }, now));
});
const env: Record<string, string> = {
  DOCKED_ISOLATED_PUBLIC: "true",
  VERCEL: "1",
  VERCEL_ENV: "preview",
  VERCEL_PROJECT_ID: "prj_C3thcg7PjP1Bnn4kR3rk4oRFegYR",
  VERCEL_ORG_ID: "team_tf6xweKKyVCj9bTppUKttJ4l",
  APP_ENV: "preview",
  SUPABASE_ENV: "preview",
  DOCKED_PUBLIC_CUSTOMERS: "true",
  REGISTRATION_ENABLED: "true",
  NEXT_PUBLIC_SUPABASE_URL: `https://${ref}.supabase.co`,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
  SITE_URL: "https://docked-preview-s24-briant-ginty.vercel.app",
  VERCEL_URL: "docked-preview-abc-briant-s-projects.vercel.app",
  DATABASE_URL: `postgresql://docked_app.${ref}:fixture@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres`,
  ...Object.fromEntries(
    [
      "DOCKED_BETA_STAGING",
      "DOCKED_PRIVATE_PREVIEW",
      "DOCKED_HOSTED_PRODUCTION",
      "DOCKED_HOSTED_REVIEW",
      "DOCKED_HOSTED_PREVIEW",
      "DOCKED_FRIENDS_BETA",
      "DOCKED_COMMERCIAL_CHECKOUT",
      "DOCKED_RETENTION_APPLY",
      "PRIZES_ENABLED",
      "COMPETITIONS_ENABLED",
      "PAID_PLANS_ENABLED",
      "SENDING_ENABLED",
      "PRO_ENTITLEMENTS_ENABLED",
      "DOCKED_OWNER_GAMEPLAY",
    ].map((k) => [k, "false"]),
  ),
};
function attendedPhoneEnvironment(): Record<string, string> {
  return {
    ...env,
    REGISTRATION_ENABLED: "false",
    DOCKED_ISOLATED_PHONE_TEST: "true",
    DOCKED_PUBLIC_PHONE_OTP: "true",
    DOCKED_ISOLATED_GOOGLE_TEST: "false",
    DOCKED_ISOLATED_PHONE_MEMBERS:
      "00000000-0000-4000-8000-000000000001,00000000-0000-4000-8000-000000000002",
    DOCKED_ISOLATED_PHONE_UNTIL: new Date(Date.now() + 3600000).toISOString(),
    DOCKED_PUBLIC_PHONE_POLICY_REFERENCE: "2026-11-11-privacy-phone-v4",
  };
}
test("attended Preview phone login and redirects use only its exact deployment origin", () => {
  const phone = attendedPhoneEnvironment();
  const origin = `https://${phone.VERCEL_URL}`;
  assert.equal(config(phone).siteUrl, origin);
  assert.equal(config(phone).registration, false);
  assert.equal(sameApplicationOrigin(origin, phone), true);
  for (const rejected of [
    null,
    phone.SITE_URL,
    "https://docked.com.au",
    "https://docked-preview-other.vercel.app",
    origin + ".evil.invalid",
    origin + "/path",
  ])
    assert.equal(sameApplicationOrigin(rejected, phone), false);
});
test("attended Preview origin rejects expired, unbound and Production configurations", () => {
  const phone = attendedPhoneEnvironment();
  for (const changed of [
    { VERCEL_ENV: "production" },
    { VERCEL_TARGET_ENV: "production" },
    { VERCEL_PROJECT_ID: "different-project" },
    { VERCEL_ORG_ID: "different-team" },
    { NEXT_PUBLIC_SUPABASE_URL: "https://pojoymtniryarxxunyvz.supabase.co" },
    { VERCEL_URL: "docked.com.au" },
    { VERCEL_URL: "docked-preview-valid.vercel.app.evil.invalid" },
    { DOCKED_ISOLATED_PHONE_UNTIL: new Date(Date.now() - 1000).toISOString() },
    { REGISTRATION_ENABLED: "true" },
    { DOCKED_ISOLATED_PHONE_MEMBERS: "" },
  ]) {
    const invalid = { ...phone, ...changed };
    assert.equal(
      sameApplicationOrigin(`https://${phone.VERCEL_URL}`, invalid),
      false,
    );
    assert.throws(() => config(invalid));
  }
});
test("closed Preview and ordinary application origins retain their existing behavior", () => {
  assert.equal(config(env).siteUrl, env.SITE_URL);
  assert.equal(sameApplicationOrigin(env.SITE_URL, env), true);
  const closed = {
    ...attendedPhoneEnvironment(),
    DOCKED_ISOLATED_PHONE_TEST: "false",
    DOCKED_PUBLIC_PHONE_OTP: "false",
  };
  assert.equal(config(closed).siteUrl, env.SITE_URL);
  assert.equal(
    sameApplicationOrigin(`https://${env.VERCEL_URL}`, closed),
    false,
  );
});
test("private phone acceptance admits only two existing accounts and keeps registration closed", () => {
  const memberA = "00000000-0000-4000-8000-000000000001";
  const memberB = "00000000-0000-4000-8000-000000000002";
  const phoneEnv = {
    ...env,
    NODE_ENV: "test" as const,
    REGISTRATION_ENABLED: "false",
    DOCKED_ISOLATED_PHONE_TEST: "true",
    DOCKED_ISOLATED_PHONE_MEMBERS: `${memberA},${memberB}`,
    DOCKED_ISOLATED_PHONE_UNTIL: new Date(Date.now() + 3600000).toISOString(),
    DOCKED_PUBLIC_PHONE_OTP: "true",
    DOCKED_PUBLIC_PHONE_POLICY_REFERENCE:
      "Founder-approved isolated OTP acceptance",
    DOCKED_ISOLATED_GOOGLE_TEST: "false",
  };
  assert.doesNotThrow(() => assertDeploymentEnvironment(phoneEnv));
  assert.equal(authUsersRelation(phoneEnv), "private.runtime_auth_users");
  assert.equal(authUiReadiness(phoneEnv, true).registrationAvailable, false);
  assert.equal(customerOnboardingEnabled(phoneEnv), false);
  assert(productionAuthRequestDenial("signup", undefined, phoneEnv));
  assert(
    productionAuthRequestDenial("signup", "old-preview-invitation", phoneEnv),
  );
  assert.equal(productionAuthRequestDenial("login", undefined, phoneEnv), null);
  assert.equal(phoneDeliveryReady(phoneEnv), true);
  assert.equal(isolatedPhoneTestIdentity(phoneEnv, memberA), true);
  assert.equal(isolatedPhoneTestIdentity(phoneEnv, memberB), true);
  assert.equal(
    isolatedPhoneTestIdentity(phoneEnv, "00000000-0000-4000-8000-000000000003"),
    false,
  );
  assert.equal(isolatedPhoneTestIdentity(env, memberA), false);
  for (const patch of [
    { REGISTRATION_ENABLED: "true" },
    { DOCKED_ISOLATED_PHONE_MEMBERS: `${memberA},${memberA}` },
    { DOCKED_ISOLATED_PHONE_MEMBERS: "*" },
    { DOCKED_ISOLATED_PHONE_UNTIL: "2000-01-01" },
    {
      DOCKED_ISOLATED_PHONE_UNTIL: new Date(
        Date.now() + 7 * 3600000,
      ).toISOString(),
    },
    { DOCKED_PUBLIC_PHONE_POLICY_REFERENCE: "" },
    { DOCKED_PUBLIC_PHONE_OTP: "false" },
    { DOCKED_ISOLATED_GOOGLE_TEST: "true" },
    { VERCEL_ENV: "production" },
    { NEXT_PUBLIC_SUPABASE_URL: "https://pojoymtniryarxxunyvz.supabase.co" },
    { DOCKED_COMMERCIAL_CHECKOUT: "true" },
  ])
    assert.throws(() => assertDeploymentEnvironment({ ...phoneEnv, ...patch }));
});
test("closed Google test window preserves isolated ledger reads without admitting checkout", () => {
  const e = {
    ...env,
    REGISTRATION_ENABLED: "false",
    DOCKED_COMMERCIAL_DATABASE_URL: `postgresql://docked_isolated_commercial.${ref}:fixture@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres`,
    DOCKED_ISOLATED_GOOGLE_TEST: "false",
  };
  assert.equal(commercialLedgerEnvironment(e), "acceptance");
  assert.equal(isolatedBillingConfiguration(e), null);
  assert.equal(
    isolatedBillingIdentity(e, "unadmitted", "unknown@example.invalid"),
    false,
  );
  assert.equal(commercialLedgerEnvironment({}), "commercial");
  for (const patch of [
    { VERCEL_ENV: "production" },
    { VERCEL_PROJECT_ID: "prj_l0rpVDPRuIRp9UcBUkudeyUK5yST" },
    { DOCKED_COMMERCIAL_CHECKOUT: "true" },
    {
      DOCKED_COMMERCIAL_DATABASE_URL: e.DOCKED_COMMERCIAL_DATABASE_URL.replace(
        "docked_isolated_commercial",
        "docked_app",
      ),
    },
    {
      DOCKED_COMMERCIAL_DATABASE_URL: e.DOCKED_COMMERCIAL_DATABASE_URL.replace(
        ref,
        "pojoymtniryarxxunyvz",
      ),
    },
  ])
    assert.throws(() => commercialLedgerEnvironment({ ...e, ...patch }));
});
test("Google TEST admission cannot select Production, a different account, live checkout or an expired window", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  const email = "docked-preview-public-member-abcdef@example.invalid";
  const e = {
    ...env,
    DOCKED_COMMERCIAL_DATABASE_URL: `postgresql://docked_isolated_commercial.${ref}:fixture@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres`,
    DOCKED_ISOLATED_GOOGLE_TEST: "true",
    NODE_ENV: "test" as const,
    REGISTRATION_ENABLED: "false",
    DOCKED_ISOLATED_GOOGLE_MEMBER: id,
    DOCKED_ISOLATED_GOOGLE_EMAIL: email,
    DOCKED_ISOLATED_GOOGLE_UNTIL: new Date(Date.now() + 3600000).toISOString(),
  };
  assert(isolatedBillingIdentity(e, id, email));
  assert.equal(customerOnboardingEnabled(e), false);
  assert(productionAuthRequestDenial("signup", undefined, e));
  assert.equal(productionAuthRequestDenial("login", undefined, e), null);
  assert(
    !isolatedBillingIdentity(e, "00000000-0000-4000-8000-000000000002", email),
  );
  assert(!isolatedBillingIdentity(e, id, "someone@example.invalid"));
  assert.equal(isolatedBillingConfiguration({}), null);
  for (const patch of [
    { VERCEL_ENV: "production" },
    { DOCKED_COMMERCIAL_CHECKOUT: "true" },
    { REGISTRATION_ENABLED: "true" },
    {
      DOCKED_ISOLATED_GOOGLE_UNTIL: new Date(
        Date.now() + 3 * 3600000,
      ).toISOString(),
    },
    { DOCKED_ISOLATED_GOOGLE_UNTIL: "2000-01-01" },
    {
      DOCKED_COMMERCIAL_DATABASE_URL: e.DOCKED_COMMERCIAL_DATABASE_URL.replace(
        ref,
        "pojoymtniryarxxunyvz",
      ),
    },
  ])
    assert.throws(() => isolatedBillingConfiguration({ ...e, ...patch }));
});
test("external Preview email uses exact expiring admission without granting transactions or invitations", () => {
  const e = {
    ...env,
    AUTH_EMAIL_ENABLED: "true",
    DOCKED_ISOLATED_EMAIL_RECIPIENT: "authorised@example.test",
    DOCKED_ISOLATED_EMAIL_UNTIL: new Date(Date.now() + 3600000).toISOString(),
  };
  assert.equal(customerEmailEnabled(e), true);
  assert.equal(
    isolatedExternalEmailRecipient(e, "authorised@example.test"),
    true,
  );
  assert.equal(
    isolatedPreviewReadOnlyIdentity(e, "authorised@example.test"),
    true,
  );
  assert.equal(isolatedExternalEmailRecipient(e, "other@example.test"), false);
  assert.equal(customerEmailEnabled(env), false);
  for (const patch of [
    { AUTH_EMAIL_ENABLED: "false" },
    { DOCKED_ISOLATED_EMAIL_UNTIL: "invalid" },
    { DOCKED_ISOLATED_EMAIL_UNTIL: "2000-01-01" },
    { DOCKED_ISOLATED_EMAIL_RECIPIENT: "a@b.test,c@d.test" },
  ])
    assert.equal(customerEmailEnabled({ ...e, ...patch }), false);
  assert.throws(() => customerEmailEnabled({ ...e, VERCEL_ENV: "production" }));
});
test("public acceptance is bound to existing protected Preview, with ordinary-customer mode and narrow Auth projections", () => {
  assert.equal(assertIsolatedPublicPreview(env), true);
  assert.doesNotThrow(() => assertDeploymentEnvironment(env));
  assert.equal(authUsersRelation(env), "private.runtime_auth_users");
  assert.equal(authSessionsRelation(env), "private.runtime_auth_sessions");
  assert.equal(assertIsolatedPublicPreview({}), false);
  assert.equal(authUiReadiness(env, true).registrationAvailable, true);
  assert.equal(authUiReadiness(env, false).registrationAvailable, false);
  assert.equal(
    isolatedPreviewReadOnlyIdentity(
      env,
      "docked-preview-public-member-a1@example.invalid",
    ),
    true,
  );
  assert.equal(
    isolatedPreviewReadOnlyIdentity(
      {},
      "docked-preview-public-member-a1@example.invalid",
    ),
    false,
  );
  assert.equal(
    isolatedPreviewReadOnlyIdentity(env, "unrelated@example.invalid"),
    false,
  );
});
test("public acceptance rejects Production, cross-project credentials, privileged runtime and checkout", () => {
  const mutations = [
    { VERCEL_ENV: "production" },
    { VERCEL_TARGET_ENV: "production" },
    { VERCEL_PROJECT_ID: "prj_l0rpVDPRuIRp9UcBUkudeyUK5yST" },
    { SITE_URL: "https://docked.com.au" },
    { NEXT_PUBLIC_SUPABASE_URL: "https://pojoymtniryarxxunyvz.supabase.co" },
    { DATABASE_URL: env.DATABASE_URL.replace(ref, "pojoymtniryarxxunyvz") },
    { DATABASE_URL: env.DATABASE_URL.replace("docked_app.", "postgres.") },
    {
      DOCKED_COMMERCIAL_DATABASE_URL: env.DATABASE_URL.replace(
        ref,
        "pojoymtniryarxxunyvz",
      ),
    },
    { DOCKED_COMMERCIAL_CHECKOUT: "true" },
    { PRIZES_ENABLED: "true" },
    { SUPABASE_SECRET_KEY: "fixture" },
    { DOCKED_GOOGLE_COMMERCIAL_PRIVATE_KEY: "fixture" },
    { DOCKED_BETA_STAGING: "true" },
    { DOCKED_RETENTION_APPLY: "true" },
    { DOCKED_ISOLATED_PUBLIC: "yes" },
  ];
  for (const change of mutations)
    assert.throws(() => assertDeploymentEnvironment({ ...env, ...change }));
});
