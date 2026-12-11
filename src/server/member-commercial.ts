import "server-only";
import { z } from "zod";
import { requireIdentity } from "./auth";
import { timePurchase } from "./purchase-timing";
import { db, rateLimit } from "./db";
import { authSessionsRelation } from "../core/auth-relations";
import { commercialPolicyVersion } from "../core/commercial-billing";
import { commercialRuntime } from "./commercial-runtime";
import { storeAccountId } from "./store-purchase-verification";
import { currentConsentVersions } from "../core/auth-readiness";
import type { CommercialLedger } from "./commercial-ledger";
import { CommercialMemberView } from "./commercial-member-view";
import { commercialCard } from "../core/commercial-presentation";
import {
  firstPartyApplePreview,
  isolatedPreviewReadOnlyIdentity,
} from "../core/isolated-public-preview.mjs";
import { isolatedBillingIdentity } from "../core/isolated-billing-acceptance";
import { appleFullPreview } from "../core/apple-review-window";
import { BillingOpsMonitor } from "./billing-ops-monitor";
import type { Sql } from "postgres";
import { CommercialMarketView } from "./commercial-market-view";
import { CommercialMarketRejected } from "./commercial-market-ledger";
import { readConversations, writeConversation } from "./market-conversation";
import type { ConversationInput } from "../core/market-conversation";
import type { ChatFace } from "../core/chat-avatar";
import type { CollectionRecord } from "../core/profile-overview";
/** Ordinary authenticated member; body never contains a customer, balance, price
 * or credited amount. TEST admission and synthetic identities are not reused. */
export class CommercialRateLimit extends Error {}
export async function memberCommercial(access: "read" | "mutation" = "read") {
  if (
    process.env.DOCKED_COMMERCIAL_SERVICE !== "true" ||
    process.env.DOCKED_BETA_STAGING === "true"
  )
    throw Error("Commercial checkout disabled");
  const who = await timePurchase("purchase_auth", requireIdentity),
    sql = db();
  const isolatedReadOnly = isolatedPreviewReadOnlyIdentity(
    process.env,
    who.user.email,
  );
  const acceptance = isolatedBillingIdentity(
    process.env,
    who.user.id,
    who.user.email,
  );
  const appleReviewer = who.user.id === process.env.DOCKED_APPLE_REVIEW_MEMBER;
  const applePackReviewer = appleReviewer && appleFullPreview(process.env);
  const checkoutEnabled =
    !appleReviewer &&
    (process.env.DOCKED_COMMERCIAL_CHECKOUT === "true" || acceptance);
  const assertTransactionIdentity = () => {
    if (appleReviewer)
      throw Error("Apple review account uses the Sandbox wallet");
    if (isolatedReadOnly && !acceptance)
      throw Error(
        "Isolated public acceptance is read-only for commercial records",
      );
  };
  if (
    !who.user.email ||
    (!isolatedReadOnly &&
      /(@synthetic\.invalid$|@example\.(com|invalid)$)/i.test(who.user.email))
  )
    throw Error("Commercial customer identity required");
  const binding = process.env.DOCKED_COMMERCIAL_ACCOUNT_BINDING_SECRET ?? "";
  if (binding.length < 32)
    throw Error("Commercial account binding unavailable");
  const account = storeAccountId(who.user.id, binding),
    versions = currentConsentVersions();
  const authorize = async () => {
    const [p] =
      await sql`select p.id from public.profiles p where p.id=${who.user.id} and p.disabled_at is null and p.country='AU' and p.age_attested and p.accepted_version=${versions.terms}
   and exists(select 1 from private.consent_events c where c.user_id=p.id and c.purpose='privacy' and c.granted and c.version=${versions.privacy} and c.id=(select id from private.consent_events where user_id=p.id and purpose='privacy' order by created_at desc,id desc limit 1))
   and exists(select 1 from lateral (select * from private.region_policies r where r.country=p.country and r.state=p.state and r.effective_from<=clock_timestamp() and r.effective_to>clock_timestamp() order by r.effective_from desc,r.id desc limit 1) r where not r.preview_community_only and r.approved and r.minimum_age=18 and r.review_at>clock_timestamp())
   and exists(select 1 from ${sql.unsafe(authSessionsRelation())} s where s.id=${who.sessionId} and s.user_id=p.id and (s.not_after is null or s.not_after>clock_timestamp()))`;
    const [phone] =
      await sql`select private.public_phone_verified(${who.user.id}::uuid) verified`;
    if (phone?.verified !== true) throw Error("Verified phone required");
    if (!p)
      throw Error("Current customer eligibility and policy consent required");
  };
  await timePurchase("purchase_admission", authorize);
  // Header, collection, history and current-price reads must not consume the
  // receipt/purchase quota. Preserve the existing mutation key and limit.
  if (
    !(await rateLimit(
      `${access === "read" ? "commercial-read" : "commercial"}:${who.user.id}`,
      access === "read" ? 90 : 15,
      60,
    ))
  )
    throw new CommercialRateLimit("Please retry shortly");
  const { ledger, verifier, worker } = await commercialRuntime();
  const withPack = async <T>(
    op: (check: (tx: Sql) => Promise<void>) => Promise<T>,
  ): Promise<T> => {
    if (!applePackReviewer) {
      assertTransactionIdentity();
      return op(authorize);
    }
    if (ledger.environment !== "acceptance")
      throw Error("Isolated Preview required");
    const { withApplePreviewPacks } = await import("./member-apple-review");
    const { assertApplePreviewInventory } =
      await import("./apple-preview-pack");
    return withApplePreviewPacks(who, () =>
      op(async (tx) => {
        await authorize();
        await tx`select commercial_billing.lock_roster_issuance()`;
        await assertApplePreviewInventory(tx);
      }),
    );
  };
  const monitor = new BillingOpsMonitor(ledger.sql);
  const marketEnabled = process.env.DOCKED_COMMERCIAL_MARKETPLACE === "true";
  const marketActor = async (tx: Sql) => {
    await authorize();
    await tx`select set_config('request.jwt.claim.sub',${who.user.id},true),set_config('request.jwt.claims',${JSON.stringify({ sub: who.user.id, session_id: who.sessionId, aal: who.aal })},true)`;
  };
  const marketParty = async (tx: Sql, target: string) => {
    const [row] =
      await tx`select commercial_billing.market_party_allowed(${who.user.id}::uuid,${target}::uuid,${versions.terms},${versions.privacy}) allowed`;
    if (row?.allowed !== true)
      throw new CommercialMarketRejected(
        "Marketplace access is unavailable for this account or counterparty.",
      );
  };
  return {
    member: who.user.id,
    collectionRecord: async (sport: "nfl" | "afl" | "nrl") => {
      const { setCommunityClaims } = await import("./community-social");
      return sql.begin(async tx => {
        await setCommunityClaims(tx, who);
        const [row] = await tx`select commercial_billing.member_record(${sport}) result`;
        return row.result as CollectionRecord;
      });
    },
    conversation: async (
      input?: ConversationInput,
      room?: string,
      before?: string,
      focus?: string,
    ) => {
      if (!marketEnabled || process.env.DOCKED_MARKET_CONVERSATIONS !== "true")
        throw Error("Conversations disabled");
      if (input) assertTransactionIdentity();
      const parties = new Map<string, string>();
      const result = await ledger.sql.begin(async (raw) => {
        const tx = raw as unknown as Sql;
        await marketActor(tx);
        await marketParty(tx, who.user.id);
        if (input)
          return writeConversation(
            tx,
            who.user.id,
            ledger.environment,
            input,
            marketParty,
          );
        return readConversations(tx, who.user.id, versions, room, before, focus, parties);
      });
      if (input || !("rooms" in result) || !result.rooms.length) return result;
      // Release the ledger connection before reading optional photos under the social role.
      try {
        const { setCommunityClaims } = await import("./community-social");
        const { chatFaces } = await import("./chat-avatars");
        const faces = await sql.begin(async tx => {
          await setCommunityClaims(tx, who);
          await tx`select private.community_assert_access(${who.user.id},'community_social')`;
          const [viewer] = await tx`select id from private.social_profiles
            where user_id=${who.user.id} and status in ('active','restricted')`;
          if (!viewer) return new Map<string, ChatFace>();
          return chatFaces(tx, viewer.id, [...parties.values(), who.user.id], "user_id");
        });
        return { ...result, self: faces.get(who.user.id), rooms: result.rooms.map(entry => {
          const party = parties.get(entry.id);
          const face = party ? faces.get(party) : undefined;
          return { ...entry, avatarUrl: face?.handle === entry.otherName?.replace(/^@/, "") ? face?.avatarUrl : null };
        }) };
      } catch {
        // A community restriction or unavailable photo service must not interrupt trade chat.
        return result;
      }
    },
    rewardSession: async <T>(work: (tx: Sql, member: string, rewards: CommercialLedger) => Promise<T>) => {
      if (isolatedReadOnly || acceptance) throw Error("Public reward member required");
      return ledger.sql.begin(async (raw) => {
        const tx = raw as unknown as Sql;
        await marketActor(tx);
        const [control] = await tx`select environment from commercial_billing.control where id`;
        if (control?.environment !== ledger.environment) throw Error("Reward environment unavailable");
        await tx`select set_config('docked.reward_terms',${versions.terms},true),set_config('docked.reward_privacy',${versions.privacy},true)`;
        const [eligibility] = await tx`select commercial_billing.reward_member(${who.user.id}::uuid) allowed`;
        if (eligibility?.allowed !== true) throw Error("Reward eligibility required");
        return work(tx, who.user.id, ledger);
      });
    },
    applePurchaseAccess: () => {
      assertTransactionIdentity();
      if (
        !checkoutEnabled ||
        acceptance ||
        ledger.environment !== "commercial" ||
        process.env.DOCKED_APPLE_COMMERCIAL_CHECKOUT !== "true" ||
        process.env.DOCKED_APPLE_COMMERCIAL_SERVICE !== "true"
      )
        throw Error("Apple checkout disabled");
      return { authorize, ledger };
    },
    view: new CommercialMemberView(
      ledger,
      who.user.id,
      authorize,
      false,
      marketEnabled,
    ),
    marketView: new CommercialMarketView(
      ledger,
      who.user.id,
      marketActor,
      versions,
      marketEnabled,
    ),
    marketStatus: async (request: string) =>
      ledger.sql.begin("read only", async (raw) => {
        const tx = raw as unknown as Sql;
        await marketActor(tx);
        const [row] =
          await tx`select details from commercial_billing.audit where actor=${who.user.id} and action='market-request' and reference=${"market:" + request}`;
        return row?.details.result ?? null;
      }),
    market: async (body: unknown) => {
      if (
        applePackReviewer &&
        firstPartyApplePreview(process.env) &&
        marketEnabled
      ) {
        return withPack((check) =>
          ledger.command(who.user.id, body, {
            actor: async (tx) => {
              await check(tx);
              await marketActor(tx);
            },
            party: marketParty,
            tradingEnabled: marketEnabled,
          }),
        );
      }
      assertTransactionIdentity();
      return ledger.command(who.user.id, body, {
        actor: marketActor,
        party: marketParty,
        tradingEnabled: marketEnabled,
        privateOffers: process.env.DOCKED_MARKET_CONVERSATIONS === "true",
      });
    },
    wallet: () => ledger.wallet(who.user.id),
    session: async () => ({
      environment: "commercial",
      isolatedTestOnly: acceptance,
      policy: commercialPolicyVersion,
      member: who.user.id,
      accountBinding: account,
      products: checkoutEnabled
        ? await ledger.checkout(who.user.id, authorize)
        : [],
      wallet: await ledger.wallet(who.user.id),
    }),
    receipt: async (body: unknown) => {
      assertTransactionIdentity();
      if (!checkoutEnabled) throw Error("Checkout disabled");
      const { token } = z
        .object({
          token: z
            .string()
            .min(1)
            .max(4096)
            .regex(/^[^\s\x00-\x1f]+$/),
        })
        .strict()
        .parse(body);
      const knownReplay = await monitor.isKnownReceiptReplay(
        token,
        who.user.id,
        account,
      );
      const receipt = await monitor.run(
        knownReplay ? "replay" : "verification",
        () =>
          timePurchase("purchase_verify", () =>
            verifier.verify(token, account),
          ),
      );
      const { duplicateObservation, ...result } = await monitor.run(
        receipt.state === "REVOKED" || receipt.refundedCents > 0
          ? "refund"
          : receipt.state === "PURCHASED" && receipt.paid
            ? "fulfilment"
            : "reconciliation",
        () =>
          timePurchase("purchase_transaction", () =>
            ledger.accept(receipt, who.user.id, token, authorize),
          ),
      );
      if (duplicateObservation) await monitor.record("receipt_duplicate_retry");
      // Google requires acknowledgement after fulfilment. The durable consume
      // job exists before this call; a failed attempt never rolls back or repeats
      // wallet crediting, and its persisted lease/backoff supports recovery.
      const acknowledged =
        result.state === "PURCHASED" &&
        (await timePurchase("purchase_ack", () =>
          worker
            .acknowledgeReceipt(result.receipt, who.user.id)
            .catch(async () => {
              await monitor.record("acknowledgement_failed");
              return false;
            }),
        ));
      if (result.state === "PURCHASED" && !acknowledged)
        console.warn(
          JSON.stringify({
            event: "google-commercial-acknowledgement-deferred",
          }),
        );
      return {
        ...result,
        wallet: await timePurchase("purchase_view", () =>
          ledger.wallet(who.user.id),
        ),
        acknowledgement: acknowledged ? "acknowledged" : "durable-worker",
      };
    },
    reconcile: async () => {
      assertTransactionIdentity();
      const refs =
        await ledger.sql`select key from commercial_billing.receipts where member_id=${who.user.id} and provider='google' order by updated_at,key limit 4`;
      for (const row of refs) {
        const ref = await ledger.reference(row.key);
        if (ref) {
          const r = await monitor.run("reconciliation", () =>
            verifier.verify(ref.token, account),
          );
          await monitor.run(
            r.state === "REVOKED" || r.refundedCents > 0
              ? "refund"
              : "reconciliation",
            () => ledger.accept(r, who.user.id, ref.token, authorize, false),
          );
        }
      }
      return { checked: refs.length, morePossible: refs.length === 4 };
    },
    buyPack: async (body: unknown) => {
      const v = z
        .object({
          request: z.string().uuid(),
          sport: z.enum(["nfl", "afl", "nrl"]),
          family: z.enum(["STANDARD", "PREMIUM"]),
          size: z.union([z.literal(1), z.literal(3), z.literal(9)]),
          configurationHash: z.string().length(64),
          confirmed: z.literal(true),
          expectedMember: z.literal(who.user.id),
        })
        .strict()
        .parse(body);
      return withPack((check) =>
        monitor.run("pack", () =>
          timePurchase("purchase_transaction", () =>
            ledger.buyPack(who.user.id, v.request, v, check),
          ),
        ),
      );
    },
    openPack: async (body: unknown) => {
      const { id } = z
        .object({
          id: z.string().uuid(),
          expectedMember: z.literal(who.user.id),
        })
        .strict()
        .parse(body);
      const r = await withPack((check) =>
        monitor.run("pack", () =>
          timePurchase("purchase_transaction", () =>
            ledger.openPack(who.user.id, id, check),
          ),
        ),
      );
      return {
        id,
        name: r.product.name,
        opened_at: r.openedAt,
        cards: r.cards.map((c) =>
          commercialCard(c as Parameters<typeof commercialCard>[0]),
        ),
      };
    },
  };
}
