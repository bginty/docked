import "server-only";
import { X509Certificate } from "node:crypto";
import {
  AppStoreServerAPIClient,
  Environment,
} from "@apple/app-store-server-library";
import type { Sql } from "postgres";
import release from "../../config/mobile-store-release.json";
import trust from "../../config/apple-store-trust.json";
import { commercialAppleProducts } from "../core/commercial-billing";
import {
  appleReviewWindow,
  appleFullPreview,
} from "../core/apple-review-window";
import { currentConsentVersions } from "../core/auth-readiness";
import {
  assertAppleReviewAccess,
  assertAppleReviewRole,
} from "./apple-review-access";
import { wallet } from "../core/credits-sandbox";
import { requireIdentity } from "./auth";
import { db, rateLimit } from "./db";
import {
  appleReviewTransportAllowed,
  reviewPool,
} from "./apple-review-transport";
import { MemberStoreTestPurchases } from "./member-store-purchases";
import {
  AppleSandboxPurchases,
  appleAccountToken,
} from "./apple-store-verification";
import { StoreTestInbox } from "./store-test-inbox";
import { CreditsSandboxStore } from "./credits-sandbox-store";
import { appleReviewOrigin } from "../core/isolated-public-preview.mjs";
import { commercialPack, commercialSports } from "../core/commercial-billing";
import { hasRequiredPackSupply } from "../core/commercial-pack-supply";

/** Public marker contains only the pinned deployment and target. It grants no session. */
export async function appleReviewReleaseMarker(origin: string) {
  if (
    origin !== appleReviewOrigin ||
    !appleFullPreview(process.env) ||
    process.env.DOCKED_COMMERCIAL_MARKETPLACE !== "true" ||
    process.env.DOCKED_LOCKER_ROOM !== "true"
  )
    throw Error("Release unavailable");
  const grant = appleReviewWindow(process.env);
  if (!grant || grant.origin !== origin || !grant.deployment)
    throw Error("Release unavailable");
  if (
    !(await appleReviewTransportAllowed(origin, {
      id: grant.member,
      email: grant.email,
    }))
  )
    throw Error("Release unavailable");
  const { commercialRuntime } = await import("./commercial-runtime");
  const { assertApplePreviewInventory } = await import("./apple-preview-pack");
  const { ledger } = await commercialRuntime();
  if (ledger.environment !== "acceptance") throw Error("Release unavailable");
  await assertApplePreviewInventory(ledger.sql);
  const offers = await ledger.checkout(
    grant.member,
    assertApplePreviewInventory,
    "apple",
  );
  if (!commercialAppleProducts.every(p => offers.some(offer => offer.id === p.id)))
    throw Error("Release unavailable");
  const [{ issuance_enabled }] =
    await ledger.sql`select issuance_enabled from commercial_billing.control where id`;
  if (!issuance_enabled) throw Error("Release unavailable");
  const pool = await ledger.sql<
    { sport: string; rarity: string; players: number }[]
  >`select sport,rarity,count(distinct player_id)::int players from commercial_billing.definitions
    where approved and issued<lifetime_cap and commercial_billing.roster_can_issue(sport,player_id) group by sport,rarity`;
  if (
    !commercialSports.every((sport) =>
      (["STANDARD", "PREMIUM"] as const).every((family) =>
        hasRequiredPackSupply(
          commercialPack(sport, family, 9),
          pool.filter((p) => p.sport === sport),
        ),
      ),
    )
  )
    throw Error("Release unavailable");
  return {
    version: 1,
    origin,
    deployment: grant.deployment,
    environment: "sandbox",
  } as const;
}

export async function withApplePreviewPacks<T>(
  who: Awaited<ReturnType<typeof requireIdentity>>,
  operation: () => Promise<T>,
): Promise<T> {
  if (!appleFullPreview(process.env))
    throw Error("Full isolated Preview required");
  const grant = appleReviewWindow(process.env)!;
  if (
    who.mfaRequired ||
    who.user.id !== grant.member ||
    who.user.email?.toLowerCase() !== grant.email.toLowerCase()
  )
    throw Error("Sandbox reviewer denied");
  const result = await reviewPool(grant.database).begin(async (tx) => {
    await assertAppleReviewRole(tx as unknown as Sql);
    await assertAppleReviewAccess(db(), tx as unknown as Sql, {
      member: who.user.id,
      email: grant.email,
      session: who.sessionId,
      purpose: grant.purpose,
      deployment: grant.deployment,
      ...currentConsentVersions(),
    });
    return { result: await operation() };
  });
  return result.result;
}
const products = commercialAppleProducts.map(({ id, credits, version }) => ({
  id,
  credits,
  version,
  scope: "account" as const,
}));

export async function memberAppleReview() {
  const grant = appleReviewWindow(process.env);
  if (!grant) throw Error("Apple Sandbox disabled");
  const who = await requireIdentity();
  if (
    who.mfaRequired ||
    who.user.id !== grant.member ||
    who.user.email?.toLowerCase() !== grant.email.toLowerCase()
  )
    throw Error("Reviewer unavailable");
  const id = who.user.id;
  const key = process.env.DOCKED_APPLE_REVIEW_REFERENCE_KEY ?? "";
  const binding = process.env.DOCKED_APPLE_REVIEW_BINDING_SECRET ?? "";
  const privateKey = process.env.DOCKED_APPLE_REVIEW_IAP_PRIVATE_KEY;
  const issuer = process.env.DOCKED_APPLE_REVIEW_ISSUER_ID ?? "";
  const keyId = process.env.DOCKED_APPLE_REVIEW_IAP_KEY_ID ?? "";
  if (
    ![key, binding].every((k) => /^[a-f0-9]{64}$/.test(k)) ||
    key === binding ||
    !privateKey ||
    !/^[A-Z0-9]{10}$/.test(keyId) ||
    !/^[a-f0-9-]{36}$/i.test(issuer)
  )
    throw Error("Sandbox configuration unavailable");
  const reader = new AppStoreServerAPIClient(
    privateKey.replace(/\\n/g, "\n"),
    keyId,
    issuer,
    release.appleBundleId,
    Environment.SANDBOX,
  );
  const sql = reviewPool(grant.database);
  const live = db();

  async function ensureAdmission(tx: Sql) {
    const active = appleReviewWindow(process.env);
    if (
      !active ||
      active.member !== id ||
      active.until !== grant!.until ||
      active.start !== grant!.start ||
      active.purpose !== grant!.purpose
    )
      throw Error("Review window changed");
    await assertAppleReviewAccess(live, tx, {
      member: id,
      email: active.email,
      session: who.sessionId,
      purpose: active.purpose,
      deployment: active.deployment,
      ...currentConsentVersions(),
    });
  }
  const inbox = new StoreTestInbox(
    {
      appleReviewWallet: sql,
      authorize: async (tx, receipt, member) => {
        if (
          receipt.provider !== "apple" ||
          receipt.environment !== "test" ||
          member !== id
        )
          throw Error("Sandbox receipt required");
        await ensureAdmission(tx);
      },
    },
    Buffer.from(key, "hex"),
  );
  await inbox.assertReady();
  if (appleFullPreview(process.env)) {
    const { commercialRuntime } = await import("./commercial-runtime");
    const { fullPreviewAppleWallet } = await import("./apple-preview-pack");
    return fullPreviewAppleWallet({
      member: id,
      account: appleAccountToken(id, binding),
      ledger: (await commercialRuntime()).ledger,
      reader,
      withGrant: async <T>(job: () => Promise<T>) => {
        const work = await sql.begin(async (tx) => {
          await ensureAdmission(tx as unknown as Sql);
          return { result: await job() };
        });
        return work.result;
      },
      rate: () => rateLimit(`apple-sandbox:${id}`, 24, 60),
    });
  }
  const verifier = AppleSandboxPurchases.verified(
    [new X509Certificate(trust.certificate).raw],
    reader,
    products,
  );
  const service = new MemberStoreTestPurchases({
    provider: "apple",
    accountBinding: appleAccountToken,
    bindingSecret: binding,
    authenticate: async () => ({ member: id, session: who.sessionId }),
    admission: async () => {
      await sql.begin(async (tx) => ensureAdmission(tx as unknown as Sql));
      return { version: "apple-review-v1", expiresAt: grant.until, products };
    },
    rateLimit: () => rateLimit(`apple-sandbox:${id}`, 24, 60),
    verify: (token, account) => verifier.verify(token, account),
    // Only the transaction ID is needed for Apple's authoritative readback.
    // Discard the device's signed JWS after verification.
    accept: (receipt, member, account) =>
      inbox.accept(receipt, member, account, receipt.key),
  });
  return {
    session: async () => {
      const session = await service.session();
      const store = new CreditsSandboxStore(
        sql,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        "apple_review_sandbox",
      );
      return {
        ...session,
        sandboxBalance: wallet(await store.read(), id).available,
      };
    },
    receipt: (body: unknown) => service.receipt(body),
  };
}
