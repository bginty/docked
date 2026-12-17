import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomInt,
  randomUUID,
} from "node:crypto";
import type { Sql } from "postgres";
import { z } from "zod";
import {
  assertCommercialApproval,
  commercialPack,
  appleProductsWithHighValue,
  approvedAppleProducts,
  approvedGoogleProducts,
  googleProductsWith500,
  commercialSports,
  integer,
  type BillingEnvironment,
  type CommercialReceipt,
  type CommercialProvider,
  type CommercialSport,
} from "../core/commercial-billing";
import { drawPackRarity } from "../core/card-economy";
import { rarityRule } from "../core/card-rarity";
import { sellerQuote, commercialSaleFeePolicy } from "../core/credits-policy";
import { digest } from "../core/scoring-engine";
import { commercialCardSnapshot } from "../core/commercial-presentation";
import { hasRequiredPackSupply } from "../core/commercial-pack-supply";
import {
  ownerPackAwardCommand,
  OwnerPackAwardRejected,
  type OwnerPackAwardReceipt,
  type OwnerPackAwardView,
} from "../core/owner-pack-awards";
type Authorize = (tx: Sql, member: string) => Promise<void>;
type AuthorizeOwner = (tx: Sql) => Promise<void>;
import { eligibleMarketPack, spendableCreditLot, unreservedCredits } from "./market-funding";
import storeRelease from "../../config/mobile-store-release.json";

export function commercialReceiptKey(
  provider: CommercialProvider,
  reference: string,
) {
  const prefix =
    provider === "apple"
      ? `apple:${storeRelease.appleBundleId}`
      : "docked.fantasy";
  return createHash("sha256")
    .update(prefix + "\0" + reference)
    .digest("hex");
}

type Funding = { lot: string; receipt: string; amount: number }[];
type PackProduct = ReturnType<typeof commercialPack>;

// Promotional only. Keep Core out of the paid product catalogue and finite draw pool.
function coreAwardPack(sport: CommercialSport) {
  const product = {
    id: `${sport}:core-award-9-v1`, sport, type: "CORE" as const, name: "Core 9 Pack",
    cards: 9 as const, priceCredits: 0, origin: "award",
  };
  return { ...product, configurationHash: digest(product) };
}
type PackDefinition = {
  id: string;
  player_id: string;
  sport: CommercialSport;
  rarity: Parameters<typeof rarityRule>[0];
  issued: number | string;
  lifetime_cap: number | string;
  snapshot: unknown;
};
const uuid = z.string().uuid();
/** Private commercial repository. Same authenticated Docked member IDs, separate
 * accounting provenance; no reads/writes or conversion of credits_sandbox. */
export class CommercialLedger {
  constructor(
    readonly sql: Sql,
    readonly environment: BillingEnvironment,
    private keys: { active: string; values: Record<string, Buffer> },
  ) {
    if (
      !/^[a-zA-Z0-9_-]{1,32}$/.test(keys.active) ||
      keys.values[keys.active]?.length !== 32
    )
      throw Error("Billing encryption configuration required");
  }
  private encrypt(token: string, key: string) {
    const iv = randomBytes(12),
      c = createCipheriv("aes-256-gcm", this.keys.values[this.keys.active], iv);
    c.setAAD(Buffer.from(`${this.environment}:${key}`));
    const data = Buffer.concat([c.update(token, "utf8"), c.final()]);
    return (
      this.keys.active +
      "." +
      Buffer.concat([iv, c.getAuthTag(), data]).toString("base64")
    );
  }
  private decrypt(value: string, key: string) {
    const [id, b64] = value.split(".");
    const k = this.keys.values[id];
    if (k?.length !== 32) throw Error("Receipt encryption key unavailable");
    const b = Buffer.from(b64, "base64"),
      c = createDecipheriv("aes-256-gcm", k, b.subarray(0, 12));
    c.setAAD(Buffer.from(`${this.environment}:${key}`));
    c.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([c.update(b.subarray(28)), c.final()]).toString(
      "utf8",
    );
  }
  protected async control(
    tx: Sql,
    scope?: "sales_enabled" | "owner_pack_award" | "referral_pack" | "transfers_enabled" | "paid_pack",
    provider: CommercialProvider = "google",
  ) {
    const [c] = await tx`select * from commercial_billing.lock_control()`;
    if (!c || c.environment !== this.environment)
      throw Error("Billing environment mismatch");
    if (scope) {
      assertCommercialApproval(
        c as Parameters<typeof assertCommercialApproval>[0],
        this.environment,
        scope === "sales_enabled" ? (provider === "apple" ? "appleCreditSalesValidUntil" : "googlePlayCreditSales") :
          scope === "transfers_enabled" ? "marketplaceTrading" :
          scope === "referral_pack" ? "referralPackValidUntil" :
          scope === "paid_pack" ? "paidPackValidUntil" : "ownerPackAwardValidUntil",
      );
      if (c[scope === "paid_pack" || scope === "referral_pack" || scope === "owner_pack_award" ? "issuance_enabled" : scope] !== true)
        throw Error("Commercial feature disabled");
    }
    return c;
  }
  protected async accounts(tx: Sql, members: string[]) {
    for (const member of [...new Set(members)].sort()) {
      uuid.parse(member);
      await tx`insert into commercial_billing.accounts(member_id) values(${member}) on conflict do nothing`;
      await tx`select member_id from commercial_billing.accounts where member_id=${member} for update`;
    }
  }
  protected async journal(
    tx: Sql,
    id: string,
    unit: "CREDITS" | "AUD_CENTS",
    actor: string,
    reason: string,
    receipt: string | null,
    lines: [string, number][],
  ) {
    if (
      lines.some(([, v]) => !Number.isSafeInteger(v)) ||
      lines.reduce((n, [, v]) => n + BigInt(v), 0n) !== 0n
    )
      throw Error("Unbalanced accounting operation");
    const inserted =
      await tx`insert into commercial_billing.journals(id,unit,actor,reason,receipt) values(${id},${unit},${actor},${reason},${receipt}) on conflict do nothing returning id`;
    if (!inserted.length) throw Error("Accounting operation already exists");
    let n = 0;
    for (const [account, amount] of lines)
      if (amount)
        await tx`insert into commercial_billing.lines values(${id},${n++},${account},${amount})`;
  }
  protected async audit(
    tx: Sql,
    actor: string,
    action: string,
    reference: string,
    details: Record<string, unknown>,
  ) {
    await tx`insert into commercial_billing.audit(actor,action,reference,details) values(${actor},${action},${reference},${tx.json(details as never)})`;
  }
  protected async noHold(tx: Sql, member: string) {
    const r =
      await tx`select id from commercial_billing.recovery_cases where member_id=${member} and state='OPEN' limit 1`;
    if (r.length)
      throw Error("Account review required before spending or purchasing");
  }
  async checkout(
    member: string,
    authorize: Authorize,
    provider: CommercialProvider = "google",
  ) {
    return this.sql.begin(async (transaction) => {
      const tx = transaction as unknown as Sql;
      const control = await this.control(tx, "sales_enabled", provider);
      const allowed = provider === "apple" ? approvedAppleProducts(control.approvals) : approvedGoogleProducts(control.approvals.googlePlayCreditSales);
      await authorize(tx, member);
      await this.noHold(tx, member);
      const products =
        await tx`select id,credits,aud_cents,version from commercial_billing.products where approved order by id`;
      return products
        .filter((p) =>
          allowed.some(
            (c) =>
              c.id === p.id &&
              c.credits === integer(p.credits) &&
              c.audCents === integer(p.aud_cents) &&
              c.version === p.version,
          ),
        )
        .map((p) => ({
          id: p.id,
          credits: integer(p.credits),
          audCents: integer(p.aud_cents),
        }));
    });
  }
  async accept(
    r: CommercialReceipt,
    member: string,
    token: string,
    authorize: Authorize,
    newCheckout = true,
  ) {
    uuid.parse(member);
    const provider = r.provider ?? "google";
    const apple = provider === "apple";
    const actor = apple ? "apple-verifier" : "google-verifier";
    const receivable = `provider:${provider}:receivable`;
    if (
      r.environment !== this.environment ||
      !r.account ||
      r.key !== commercialReceiptKey(provider, token) ||
      (apple &&
        (!/^\d{1,32}$/.test(token) ||
          r.orderId !== token ||
          !uuid.safeParse(r.account).success ||
          r.account !== r.account.toLowerCase() ||
          r.providerAt === null ||
          !Number.isFinite(Date.parse(r.providerAt))))
    )
      throw Error("Receipt environment or reference mismatch");
    // A previously bound receipt must remain reconcilable after product retirement.
    const products = apple ? appleProductsWithHighValue : googleProductsWith500;
    const product = products.find((p) => p.id === r.product.id);
    if (!product || digest(product) !== digest(r.product))
      throw Error("Unapproved credit allocation");
    if (
      apple &&
      ((r.state === "PURCHASED" && (!r.paid || r.refundedCents !== 0)) ||
        (r.refundedCents > 0 && !["REVOKED", "REVIEW"].includes(r.state)) ||
        (r.grossCents === null
          ? r.refundedCents !== 0
          : r.refundedCents > r.grossCents) ||
        (r.reviewReason === "refund-reversed" &&
          (r.state !== "REVIEW" || r.refundedCents !== 0)))
    )
      throw Error("Inconsistent Apple payment observation");
    return this.sql.begin(async (transaction) => {
      const tx = transaction as unknown as Sql;
      await this.control(tx);
      await tx`select pg_advisory_xact_lock(hashtextextended(${r.key},512))`;
      const [old] =
        await tx`select * from commercial_billing.receipts where key=${r.key} for update`;
      if (
        old &&
        (old.provider !== provider ||
          old.member_id !== member ||
          old.account_binding !== r.account ||
          old.environment !== r.environment ||
          digest(old.product) !== digest(r.product))
      )
        throw Error("Receipt already bound to another account or product");
      await this.accounts(tx, [member]);
      await authorize(tx, member);
      if (!old) {
        if (!newCheckout)
          throw Error("Unbound notification cannot credit an account");
        const control = await this.control(tx, "sales_enabled", provider);
        const allowed = apple ? approvedAppleProducts(control.approvals) : approvedGoogleProducts(control.approvals.googlePlayCreditSales);
        if (!allowed.some((p) => p.id === product.id))
          throw Error("Product activation pending");
        await this.noHold(tx, member);
        const [p] =
          await tx`select * from commercial_billing.lock_product(${product.id})`;
        if (
          !p?.approved ||
          integer(p.credits) !== product.credits ||
          integer(p.aud_cents) !== product.audCents ||
          p.version !== product.version
        )
          throw Error("Product activation pending");
      }
      // Refund/revocation is terminal. Pending cannot replace a completed purchase.
      let state = r.state;
      if (
        old &&
        (["CANCELLED", "REVOKED"].includes(old.state) ||
          (old.state !== "PENDING" && state === "PENDING"))
      )
        state = old.state;
      if (old?.state === "REVIEW" && state === "PURCHASED") state = "REVIEW";
      const stale = Boolean(
        old?.provider_at &&
        r.providerAt &&
        new Date(r.providerAt) < new Date(old.provider_at),
      );
      if (apple && old) {
        const duplicate =
          await tx`select 1 from commercial_billing.receipt_events where receipt=${r.key} and fingerprint=${digest(r)}`;
        if (duplicate.length)
          return {
            state: String(old.state),
            receipt: r.key,
            duplicateObservation: true,
          };
      }
      if (
        apple &&
        old &&
        (stale ||
          (old.state === "REVIEW" &&
            old.money_recorded &&
            r.state === "PURCHASED"))
      ) {
        const observation =
          await tx`insert into commercial_billing.receipt_events(receipt,state,fingerprint)
          values(${r.key},${r.state},${digest(r)}) on conflict do nothing returning id`;
        return {
          state: String(old.state),
          receipt: r.key,
          duplicateObservation: observation.length === 0,
        };
      }
      const gross =
        old?.gross_cents != null ? integer(old.gross_cents) : r.grossCents;
      if (
        old?.gross_cents != null &&
        r.grossCents != null &&
        integer(old.gross_cents) !== r.grossCents
      )
        throw Error("Order amount changed; financial review required");
      const refunded = Math.max(
        integer(old?.refunded_cents ?? 0),
        r.refundedCents,
      );
      if (stale && refunded <= integer(old?.refunded_cents ?? 0))
        state = old.state;
      const oldNetRefund = integer(
        old?.apple_net_refund_cents ?? old?.refunded_cents ?? 0,
      );
      const reversal =
        apple && r.reviewReason === "refund-reversed" && r.state === "REVIEW";
      let netRefund = refunded;
      if (apple) {
        // Late hints can carry an older signed observation. Historical refunds stay
        // immutable, while the effective net refund tracks authoritative reversals.
        netRefund = oldNetRefund;
        if (reversal) {
          state = "REVIEW";
          netRefund = 0;
        } else if (r.refundedCents > 0) {
          state = r.state;
          netRefund = Math.max(oldNetRefund, r.refundedCents);
        }
      }
      await tx`insert into commercial_billing.receipts(key,provider,member_id,account_binding,environment,product,state,order_id,encrypted_reference,gross_cents,tax_cents,refunded_cents,apple_net_refund_cents,provider_at)
        values(${r.key},${provider},${member},${r.account},${r.environment},${tx.json(r.product)},${state},${r.orderId},${this.encrypt(token, r.key)},${gross},${r.taxCents},${refunded},${apple ? netRefund : null},${r.providerAt})
        on conflict(key) do update set state=excluded.state,order_id=coalesce(commercial_billing.receipts.order_id,excluded.order_id),gross_cents=coalesce(commercial_billing.receipts.gross_cents,excluded.gross_cents),tax_cents=coalesce(commercial_billing.receipts.tax_cents,excluded.tax_cents),refunded_cents=excluded.refunded_cents,apple_net_refund_cents=excluded.apple_net_refund_cents,provider_at=greatest(commercial_billing.receipts.provider_at,excluded.provider_at),updated_at=clock_timestamp()`;
      const newObservation =
        await tx`insert into commercial_billing.receipt_events(receipt,state,fingerprint) values(${r.key},${r.state},${digest(r)}) on conflict do nothing returning id`;
      const charged =
        old?.money_recorded || (r.paid && gross !== null && gross > 0);
      if (charged && !old?.money_recorded) {
        await this.journal(
          tx,
          `${r.key}:charge`,
          "AUD_CENTS",
          actor,
          "Gross customer charge; provider settlement and fees unconfirmed",
          r.key,
          [
            [receivable, gross!],
            ["liability:unallocated-digital-value", -gross!],
          ],
        );
        await tx`update commercial_billing.receipts set money_recorded=true where key=${r.key}`;
      }
      if (state === "PURCHASED" && !old?.credited) {
        if (gross !== product.audCents || refunded)
          throw Error("Exact approved price and unrefunded order required");
        await tx`insert into commercial_billing.lots(member_id,receipt,source,original,remaining) values(${member},${r.key},${r.key},${product.credits},${product.credits})`;
        await this.journal(
          tx,
          `${r.key}:credit`,
          "CREDITS",
          actor,
          apple
            ? "Verified Apple consumable credit fulfilment"
            : "Verified Google consumable credit fulfilment",
          r.key,
          [
            [`member:${member}`, product.credits],
            ["system:issued", -product.credits],
          ],
        );
        await tx`update commercial_billing.receipts set credited=true where key=${r.key}`;
      }
      const refundDelta = netRefund - oldNetRefund;
      if (refundDelta && charged)
        await this.journal(
          tx,
          apple
            ? `${r.key}:refund:${digest(r)}`
            : `${r.key}:refund:${refunded}`,
          "AUD_CENTS",
          actor,
          refundDelta < 0
            ? "Verified Apple refund reversal"
            : "Verified provider refund; not a new customer payment",
          r.key,
          [
            [receivable, -refundDelta],
            ["liability:refund-recovery", refundDelta],
          ],
        );
      if (["REVOKED", "CANCELLED", "REVIEW"].includes(state)) {
        const [lot] =
          await tx`select * from commercial_billing.lots where source=${r.key} for update`;
        let exposure = lot
          ? integer(lot.original) -
            integer(lot.remaining) -
            integer(lot.refund_removed)
          : 0;
        if (
          lot &&
          state === "REVOKED" &&
          netRefund === gross &&
          integer(lot.remaining) > 0
        ) {
          const remaining = integer(lot.remaining);
          await this.journal(
            tx,
            `${r.key}:reverse-unspent`,
            "CREDITS",
            actor,
            "Reverse only unspent credits from the refunded purchase",
            r.key,
            [
              [`member:${member}`, -remaining],
              ["system:issued", remaining],
            ],
          );
          await tx`update commercial_billing.lots set remaining=0,refund_removed=refund_removed+${remaining} where id=${lot.id}`;
        }
        if (
          state === "REVIEW" ||
          (lot && (exposure > 0 || state === "CANCELLED"))
        ) {
          if (state === "REVIEW")
            exposure = lot
              ? integer(lot.original) - integer(lot.refund_removed)
              : 0;
          await tx`insert into commercial_billing.recovery_cases(id,receipt,member_id,exposure_credits,reason)
            values(${r.key},${r.key},${member},${exposure},${state === "REVIEW" ? (reversal ? "Apple reversed a refund; review member remedy and prior adjustments" : r.reviewReason === "account-unavailable" ? "Account unavailable; provider refund/remedy review required" : "Provider amount/partial-refund review") : "Refunded funding already used; no automatic debt or card confiscation"}) on conflict(receipt) do update set exposure_credits=excluded.exposure_credits,reason=excluded.reason,revision=commercial_billing.recovery_cases.revision+1 where commercial_billing.recovery_cases.state='OPEN' and (commercial_billing.recovery_cases.exposure_credits is distinct from excluded.exposure_credits or commercial_billing.recovery_cases.reason is distinct from excluded.reason)`;
        }
        if (state === "REVOKED" && exposure === 0) {
          // A prior partial-refund review remains an explicit support decision,
          // but its exposure and revision must reflect the completed reversal.
          await tx`update commercial_billing.recovery_cases set exposure_credits=0,reason='Completed refund; no spent-credit exposure; review release',revision=revision+1 where receipt=${r.key} and state='OPEN' and (exposure_credits<>0 or reason<>'Completed refund; no spent-credit exposure; review release')`;
        }
        await tx`update commercial_billing.jobs set state='done',lease=null,lease_until=null,completed_at=clock_timestamp() where id=${`consume:${r.key}`} and state<>'done'`;
      } else if (state === "PURCHASED" && !apple)
        await tx`insert into commercial_billing.jobs(id,receipt,kind) values(${`consume:${r.key}`},${r.key},'consume') on conflict do nothing`;
      if (newObservation.length)
        await this.audit(tx, member, "provider-observation", r.key, {
          state,
          environment: r.environment,
          credited: Boolean(old?.credited || state === "PURCHASED"),
        });
      return {
        state,
        receipt: r.key,
        duplicateObservation: newObservation.length === 0,
      };
    });
  }
  async reference(key: string, provider: CommercialProvider = "google") {
    const [r] = await this
      .sql`select key,member_id,account_binding,encrypted_reference,state,credited,apple_net_refund_cents from commercial_billing.receipts where key=${key} and environment=${this.environment} and provider=${provider}`;
    return r
      ? {
          key: String(r.key),
          member_id: String(r.member_id),
          account_binding: String(r.account_binding),
          state: String(r.state),
          appleNetRefundCents: integer(r.apple_net_refund_cents ?? 0),
          credited: r.credited === true,
          token: this.decrypt(r.encrypted_reference, key),
        }
      : null;
  }
  async wallet(member: string, sql: Sql = this.sql) {
    uuid.parse(member);
    const [r] = await sql`select coalesce(sum(l.remaining),0)::text balance,
      coalesce(sum(${unreservedCredits(sql)}) filter(where ${spendableCreditLot(sql, this.environment, false)}),0)::text available,
      exists(select 1 from commercial_billing.recovery_cases where member_id=${member} and state='OPEN') held
      from commercial_billing.lots l where l.member_id=${member} and l.remaining>0`;
    const balance = integer(r.balance);
    const spendable = r.held ? 0 : integer(r.available);
    return {
      balance,
      spendable,
      held: balance - spendable,
      reviewRequired: r.held === true,
      withdrawable: 0,
      environment: this.environment,
    };
  }
  protected async spend(
    tx: Sql,
    member: string,
    amount: number,
    market = false,
  ): Promise<Funding> {
    await this.noHold(tx, member);
    const lots =
      await tx`select l.id,l.receipt,${unreservedCredits(tx)} as remaining from commercial_billing.lots l where l.member_id=${member} and ${unreservedCredits(tx)}>0 and ${spendableCreditLot(tx, this.environment, market)} order by l.created_at,l.id for update of l`;
    if (lots.reduce((s, l) => s + integer(l.remaining), 0) < amount)
      throw Error("Insufficient Docked Credits");
    let remaining = amount;
    const parts: Funding = [];
    for (const l of lots) {
      if (!remaining) break;
      const n = Math.min(remaining, integer(l.remaining));
      await tx`update commercial_billing.lots set remaining=remaining-${n} where id=${l.id}`;
      parts.push({ lot: l.id, receipt: l.receipt, amount: n });
      remaining -= n;
    }
    return parts;
  }
  /** One global order also covers an award containing several sports. */
  private async packPool(tx: Sql, sports: CommercialSport[]) {
    await tx`select commercial_billing.lock_roster_issuance()`;
    const pool = await tx<
      PackDefinition[]
    >`select id,player_id,sport,rarity,issued,lifetime_cap,snapshot from commercial_billing.definitions where sport=any(${[...new Set(sports)]}::text[]) and approved and rarity<>'CORE' and commercial_billing.roster_can_issue(sport,player_id) order by id for update`;
    for (const definition of pool) {
      const snapshot = commercialCardSnapshot.parse(definition.snapshot);
      if (this.environment === "commercial" && snapshot.synthetic)
        throw Error("Synthetic cards cannot be commercial inventory");
      if (
        integer(definition.lifetime_cap) !==
        rarityRule(definition.rarity).lifetimeCap
      )
        throw Error("Approved lifetime supply mismatch");
    }
    return pool;
  }
  private drawPack(product: PackProduct, definitions: PackDefinition[]) {
    const pool = definitions.filter((d) => d.sport === product.sport);
    const availablePlayers = new Map<string, Set<string>>();
    for (const definition of pool) {
      if (integer(definition.issued) >= integer(definition.lifetime_cap))
        continue;
      const players =
        availablePlayers.get(definition.rarity) ?? new Set<string>();
      players.add(definition.player_id);
      availablePlayers.set(definition.rarity, players);
    }
    if (
      !hasRequiredPackSupply(
        product,
        [...availablePlayers].map(([rarity, players]) => ({
          rarity,
          players: players.size,
        })),
      )
    )
      throw Error("Pack supply unavailable; no charge or substitution");
    const chosen: PackDefinition[] = [];
    const players = new Set<string>();
    const evidence = [];
    for (let slot = 0; slot < product.cards; slot++) {
      const rarity = drawPackRarity(product, slot);
      const eligible = pool.filter(
        (definition) =>
          definition.rarity === rarity &&
          integer(definition.issued) < integer(definition.lifetime_cap) &&
          !players.has(definition.player_id),
      );
      if (!eligible.length)
        throw Error("Pack supply unavailable; no charge or substitution");
      const definition = eligible[randomInt(eligible.length)];
      players.add(definition.player_id);
      chosen.push(definition);
      evidence.push({
        rarity,
        poolHash: digest(eligible.map((item) => item.id)),
        eligiblePlayers: eligible.length,
      });
    }
    return { chosen, evidence };
  }
  private async allocatePack(
    tx: Sql,
    member: string,
    request: string,
    product: PackProduct,
    draw: ReturnType<CommercialLedger["drawPack"]>,
    funding: Funding,
    policy: string,
    grant?: { id: string; index: number } | { referralSpin: string } | { friendClaim: string },
  ) {
    const id =
      grant && "referralSpin" in grant ? grant.referralSpin : randomUUID();
    if (grant && "referralSpin" in grant)
      await tx`insert into commercial_billing.packs(id,member_id,request,product,price,funding,draw_evidence,policy_version,referral_spin_id) values(${id},${member},${request},${tx.json(product)},0,'[]'::jsonb,${tx.json(draw.evidence)},${policy},${grant.referralSpin})`;
    else if (grant && "friendClaim" in grant)
      await tx`insert into commercial_billing.packs(id,member_id,request,product,price,funding,draw_evidence,policy_version,friend_claim) values(${id},${member},${request},${tx.json(product)},0,'[]'::jsonb,${tx.json(draw.evidence)},${policy},${grant.friendClaim})`;
    else if (grant)
      await tx`insert into commercial_billing.packs(id,member_id,request,product,price,funding,draw_evidence,policy_version,award_id,award_index) values(${id},${member},${request},${tx.json(product)},0,'[]'::jsonb,${tx.json(draw.evidence)},${policy},${grant.id},${grant.index})`;
    else
      await tx`insert into commercial_billing.packs(id,member_id,request,product,price,funding,draw_evidence,policy_version) values(${id},${member},${request},${tx.json(product)},${product.priceCredits},${tx.json(funding)},${tx.json(draw.evidence)},${policy})`;
    for (const [slot, definition] of draw.chosen.entries()) {
      const card = randomUUID();
      const serial = integer(definition.issued) + 1;
      await tx`insert into commercial_billing.cards(id,definition,serial,owner_id,pack,slot) values(${card},${definition.id},${serial},${member},${id},${slot})`;
      await tx`insert into commercial_billing.ownership_events(card,to_member,reference) values(${card},${member},${`pack:${id}`})`;
      // card_guard advanced the locked database counter. Keep this pool current
      // for the next pack in the same transaction; never reuse a stale serial.
      definition.issued = serial;
    }
    return id;
  }
  async redeemReferral(
    tx: Sql,
    member: string,
    spin: string,
    sport: CommercialSport,
    versions: { terms: string; privacy: string },
  ) {
    const [row] =
      await tx`select commercial_billing.redeem_referral_spin(${spin}::uuid,${sport},${versions.terms},${versions.privacy}) result`;
    const prize = row.result;
    if (prize.standardPending !== true) return prize;
    return this.allocateStandardReferral(tx, member, spin, sport, prize);
  }
  async deliverFriendPair(claim: string, versions: { terms: string; privacy: string }) {
    return this.sql.begin(async raw => {
      const tx = raw as unknown as Sql;
      const [row] = await tx`select commercial_billing.reserve_friend_pair(${claim}::uuid,${versions.terms},${versions.privacy}) result`;
      if (!row.result) return false;
      const { sponsor, joined, sport, customerOnly } = z.object({
        sponsor: uuid, joined: uuid, sport: z.enum(["afl", "nrl", "nfl"]), customerOnly: z.boolean().default(false),
      }).parse(row.result);
      const control = await this.control(tx, "referral_pack");
      const members = customerOnly ? [joined] : [sponsor, joined].sort();
      await this.accounts(tx, members);
      const product = commercialPack(sport, "STANDARD", 9);
      const pool = await this.packPool(tx, [sport]);
      for (const member of members) {
        await this.noHold(tx, member);
        const pack = await this.allocatePack(tx, member, claim, product,
          this.drawPack(product, pool), [], control.policy_version, { friendClaim: claim });
        await this.audit(tx, member, "friend-standard-pack-issued", pack, { claim, sport, cards: 9 });
      }
      return members.length;
    });
  }
  async deliverRoundOneReferral(spin: string, versions: { terms: string; privacy: string }) {
    return this.sql.begin(async (raw) => {
      const tx = raw as unknown as Sql;
      const [row] = await tx`select commercial_billing.reserve_round_one_award(${spin}::uuid,${versions.terms},${versions.privacy}) result`;
      if (!row.result) return false;
      const prize = row.result;
      const sport = z.enum(["afl", "nrl", "nfl"]).parse(prize.sport);
      await this.allocateStandardReferral(tx, uuid.parse(prize.member), spin, sport, prize);
      return true;
    });
  }
  private async allocateStandardReferral(
    tx: Sql, member: string, spin: string, sport: CommercialSport,
    prize: { id: string; sport: string; count: number; type: string; slot: number },
  ) {
    const size = z
      .union([z.literal(1), z.literal(3), z.literal(9)])
      .parse(prize.count);
    if (prize.id !== spin || prize.type !== "STANDARD" || prize.sport !== sport)
      throw Error("Referral reservation does not match the earned pack");
    const control = await this.control(tx, "referral_pack");
    await this.accounts(tx, [member]);
    await this.noHold(tx, member);
    const product = commercialPack(sport, "STANDARD", size);
    const draw = this.drawPack(product, await this.packPool(tx, [sport]));
    await this.allocatePack(
      tx,
      member,
      spin,
      product,
      draw,
      [],
      control.policy_version,
      { referralSpin: spin },
    );
    await this.audit(tx, member, "standard-referral-pack-issued", spin, {
      sport,
      cards: size,
      configuration: product.configurationHash,
    });
    return { id: spin, count: size, sport, type: "STANDARD", slot: prize.slot };
  }
  async buyPack(
    member: string,
    request: string,
    input: {
      sport: CommercialSport;
      family: "STANDARD" | "PREMIUM";
      size: 1 | 3 | 9;
      configurationHash: string;
      confirmed: true;
    },
    authorize: Authorize,
  ) {
    uuid.parse(member);
    uuid.parse(request);
    if (input.confirmed !== true)
      throw Error("Explicit pack confirmation required");
    const p = commercialPack(input.sport, input.family, input.size);
    return this.sql.begin(async (transaction) => {
      const tx = transaction as unknown as Sql;
      const c = await this.control(tx, "paid_pack");
      await this.accounts(tx, [member]);
      await authorize(tx, member);
      const [prior] =
        await tx`select p.id,p.price,p.product,to_jsonb(p)->>'award_id' award_id from commercial_billing.packs p where p.member_id=${member} and p.request=${request}`;
      if (prior) {
        if (
          integer(prior.price) === 0 ||
          prior.award_id ||
          prior.product.configurationHash !== input.configurationHash ||
          prior.product.sport !== input.sport ||
          prior.product.type !== input.family ||
          prior.product.cards !== input.size
        )
          throw Error("Purchase retry conflicts with original product");
        return { id: prior.id, price: integer(prior.price), cards: input.size };
      }
      if (p.configurationHash !== input.configurationHash)
        throw Error("Pack quote changed; review again");
      await this.noHold(tx, member);
      const pool = await this.packPool(tx, [p.sport]);
      const draw = this.drawPack(p, pool);
      const funding = await this.spend(tx, member, p.priceCredits);
      const id = await this.allocatePack(
        tx,
        member,
        request,
        p,
        draw,
        funding,
        c.policy_version,
      );
      await this.journal(
        tx,
        `pack:${id}`,
        "CREDITS",
        member,
        "Confirmed pack purchase",
        null,
        [
          [`member:${member}`, -p.priceCredits],
          ["system:pack-consumed", p.priceCredits],
        ],
      );
      await this.audit(tx, member, "pack-purchased", id, {
        product: p.id,
        cards: p.cards,
        price: p.priceCredits,
      });
      return { id, price: p.priceCredits, cards: p.cards };
    });
  }
  private async awardReceipts(
    tx: Sql,
    ids: string[],
  ): Promise<OwnerPackAwardReceipt[]> {
    if (!ids.length) return [];
    const rows = await tx<
      {
        id: string;
        request: string;
        member_id: string;
        recipient_name: string;
        actor: string;
        reason: "PROMOTION" | "PRIZE";
        reference: string;
        created_at: string | Date;
        packs: OwnerPackAwardReceipt["packs"];
      }[]
    >`select a.id,a.request,a.member_id,a.recipient_name,a.actor,a.reason,a.reference,a.created_at,
      coalesce(jsonb_agg(jsonb_build_object('id',p.id,'sport',p.product->>'sport','family',p.product->>'type',
        'size',(p.product->>'cards')::integer,'name',p.product->>'name') order by p.award_index) filter(where p.id is not null),'[]'::jsonb) packs
      from commercial_billing.pack_awards a left join commercial_billing.packs p on p.award_id=a.id
      where a.id=any(${ids}::uuid[]) group by a.id order by a.created_at desc,a.id desc`;
    return rows.map((row) => ({
      id: row.id,
      request: row.request,
      member: row.member_id,
      recipientName: row.recipient_name,
      actor: row.actor,
      reason: row.reason,
      reference: row.reference,
      createdAt: new Date(row.created_at).toISOString(),
      packs: row.packs,
    }));
  }
  async ownerPackAwards(
    actor: string,
    authorize: AuthorizeOwner,
    offset = 0,
  ): Promise<OwnerPackAwardView> {
    uuid.parse(actor);
    z.number().int().min(0).max(100000).parse(offset);
    return this.sql.begin(async (transaction) => {
      const tx = transaction as unknown as Sql;
      await authorize(tx);
      await tx`select commercial_billing.pack_award_actor(${actor}::uuid)`;
      const control = await this.control(tx);
      let enabled = control.issuance_enabled === true;
      try {
        assertCommercialApproval(
          control as Parameters<typeof assertCommercialApproval>[0],
          this.environment,
          "ownerPackAwardValidUntil",
        );
      } catch {
        enabled = false;
      }
      const supply = await tx<
        {
          sport: CommercialSport;
          rarity: string;
          players: number;
        }[]
      >`select sport,rarity,count(distinct player_id) filter(where issued<lifetime_cap and commercial_billing.roster_can_issue(sport,player_id))::integer players
          from commercial_billing.definitions where approved and rarity<>'CORE' group by sport,rarity
        union all
        select sport,'CORE',count(*)::integer from commercial_billing.definitions
          where approved and rarity='RARE' and nullif(btrim(rights_reference),'') is not null
            and (${this.environment}='acceptance' or snapshot->'synthetic'='false'::jsonb)
            and commercial_billing.roster_can_issue(sport,player_id) group by sport`;
      const products: OwnerPackAwardView["products"] = [];
      for (const sport of commercialSports) {
        const pool = supply.filter((row) => row.sport === sport);
        // A sport without any approved definitions is not activated by awards.
        if (!pool.length) continue;
        for (const family of ["STANDARD", "PREMIUM"] as const)
          for (const size of [1, 3, 9] as const) {
            const product = commercialPack(sport, family, size);
            products.push({
              id: product.id,
              name: product.name,
              sport,
              family,
              size,
              configurationHash: product.configurationHash,
              available: enabled && hasRequiredPackSupply(product, pool),
            });
          }
        const core = coreAwardPack(sport);
        products.push({
          id: core.id, name: core.name, sport, family: core.type, size: core.cards,
          configurationHash: core.configurationHash,
          available: enabled && pool.some(row => row.rarity === "CORE" && row.players >= core.cards),
        });
      }
      const page = await tx<
        { id: string }[]
      >`select id from commercial_billing.pack_awards order by created_at desc,id desc limit 21 offset ${offset}`;
      return {
        enabled,
        products,
        awards: await this.awardReceipts(
          tx,
          page.slice(0, 20).map((row) => row.id),
        ),
        next: page.length > 20 ? offset + 20 : null,
      };
    });
  }
  async awardPacks(
    actor: string,
    input: unknown,
    authorize: AuthorizeOwner,
    versions: { terms: string; privacy: string },
  ): Promise<OwnerPackAwardReceipt> {
    uuid.parse(actor);
    const command = ownerPackAwardCommand.parse(input);
    const commandHash = digest(command);
    let priorAbsent = false;
    try {
      return await this.sql.begin(async (transaction) => {
        const tx = transaction as unknown as Sql;
        await authorize(tx);
        await tx`select commercial_billing.pack_award_actor(${actor}::uuid)`;
        await tx`select pg_advisory_xact_lock(hashtextextended(${"owner-pack-award:" + actor + ":" + command.request},0))`;
        await this.control(tx);
        const [prior] =
          await tx`select id,command,command_hash from commercial_billing.pack_awards where actor=${actor} and request=${command.request}`;
        if (prior) {
          if (
            prior.command_hash !== commandHash ||
            digest(prior.command) !== commandHash
          )
            throw Error("Award request conflicts with original award");
          const [receipt] = await this.awardReceipts(tx, [prior.id]);
          if (!receipt) throw Error("Saved award receipt unavailable");
          return receipt;
        }
        priorAbsent = true;
        const control = await this.control(tx, "owner_pack_award");
        await this.accounts(tx, [command.member]);
        await tx`select commercial_billing.pack_award_recipient(${actor}::uuid,${command.member}::uuid,${versions.terms},${versions.privacy})`;
        await this.noHold(tx, command.member);
        const products = command.lines.flatMap((line) => {
          const product = line.family === "CORE"
            ? coreAwardPack(line.sport)
            : commercialPack(line.sport, line.family, line.size);
          if (product.configurationHash !== line.configurationHash)
            throw new OwnerPackAwardRejected(
              "Pack details changed. Refresh the pack options and review again.",
            );
          return Array.from({ length: line.quantity }, () => product);
        });
        const finite = products.filter(product => product.type !== "CORE");
        const pool = finite.length ? await this.packPool(tx, finite.map(product => product.sport)) : [];
        const [award] =
          await tx`select * from commercial_billing.create_pack_award(${actor}::uuid,${tx.json(command)},${commandHash},${tx.json(products)},${versions.terms},${versions.privacy})`;
        if (!award) throw Error("Pack award could not be prepared");
        for (const [index, product] of products.entries()) {
          // The award insert trigger fulfils Core lines in this same transaction.
          if (product.type === "CORE") continue;
          const draw = this.drawPack(product, pool);
          await this.allocatePack(
            tx,
            command.member,
            randomUUID(),
            product,
            draw,
            [],
            control.policy_version,
            { id: award.id, index },
          );
        }
        await this.audit(tx, actor, "packs-awarded", award.id, {
          member: command.member,
          request: command.request,
          reason: command.reason,
          reference: command.reference,
          packs: products.length,
          cards: products.reduce((total, product) => total + product.cards, 0),
        });
        const [receipt] = await this.awardReceipts(tx, [award.id]);
        if (!receipt) throw Error("Pack award receipt unavailable");
        return receipt;
      });
    } catch (error) {
      if (error instanceof OwnerPackAwardRejected) throw error;
      // Only known business declines after the replay lookup are terminal.
      // Network/commit failures, owner-session changes and request conflicts
      // retain the same request for recovery instead of risking a second award.
      if (priorAbsent && error instanceof Error) {
        const message = error.message;
        if (message === "Pack supply unavailable; no charge or substitution" || message === "Insufficient eligible Core players")
          throw new OwnerPackAwardRejected(
            "The full selection is no longer available. No packs were issued. Refresh and review your selection.",
          );
        if (message === "Account review required before spending or purchasing")
          throw new OwnerPackAwardRejected(
            "This customer has a financial hold. No packs were issued.",
          );
        if (
          (error as Error & { code?: string }).code === "P0001" &&
          [
            "Eligible commercial customer required",
            "Eligible commercial customer without a financial hold required",
          ].includes(message)
        )
          throw new OwnerPackAwardRejected(
            "This customer is not currently eligible to receive packs. Check their verification and account status.",
          );
        if (
          [
            "Commercial feature disabled",
            "Commercial approval expired or pending",
            "Commercial approval pending",
            "Unsupported commercial launch scope",
          ].includes(message)
        )
          throw new OwnerPackAwardRejected(
            "Pack issuance is currently unavailable. No packs were issued.",
          );
      }
      throw error;
    }
  }
  async openPack(member: string, id: string, authorize: Authorize) {
    uuid.parse(member);
    uuid.parse(id);
    return this.sql.begin(async (transaction) => {
      const tx = transaction as unknown as Sql;
      await this.control(tx);
      await this.accounts(tx, [member]);
      await authorize(tx, member);
      const [pack] =
        await tx`select opened_at,product from commercial_billing.packs where id=${id} and member_id=${member} for update`;
      if (!pack) throw Error("Pack not found");
      if (!pack.opened_at) {
        await this.noHold(tx, member);
        const [opened] =
          await tx`update commercial_billing.packs set opened_at=clock_timestamp() where id=${id} returning opened_at`;
        pack.opened_at = opened.opened_at;
        await this.audit(tx, member, "pack-opened", id, {
          cards: pack.product.cards,
        });
      }
      // Existing opened receipts stay readable after a hold or subsequent transfer.
      return {
        pack: id,
        openedAt: new Date(pack.opened_at).toISOString(),
        product: pack.product,
        cards:
          await tx`select c.id,c.definition,c.serial,d.player_id,d.sport,d.rarity,d.lifetime_cap,commercial_billing.season_face(d.sport,d.player_id,d.snapshot) as snapshot from commercial_billing.cards c join commercial_billing.definitions d on d.id=c.definition where c.pack=${id} order by c.slot`,
      };
    });
  }
  async list(
    member: string,
    card: string,
    price: number,
    authorize: Authorize,
  ) {
    uuid.parse(member);
    uuid.parse(card);
    sellerQuote(price);
    return this.sql.begin(async (transaction) => {
      const tx = transaction as unknown as Sql;
      await tx`select pg_advisory_xact_lock(71820342)`;
      await this.control(tx, "transfers_enabled");
      await this.accounts(tx, [member]);
      await authorize(tx, member);
      await this.noHold(tx, member);
      const [c] =
        await tx`select c.* from commercial_billing.cards c join commercial_billing.packs p on p.id=c.pack join commercial_billing.definitions d on d.id=c.definition where c.id=${card} and c.owner_id=${member} and not c.locked and d.rarity<>'CORE' and ${eligibleMarketPack(tx, this.environment)} for update of c`;
      if (!c) throw Error("Owned, opened, unlocked card required");
      const [listing] =
        await tx`insert into commercial_billing.listings(card,seller,fee_policy,price) values(${card},${member},${commercialSaleFeePolicy},${price}) returning id`;
      return listing;
    });
  }
  async buyListing(
    member: string,
    id: string,
    price: number,
    revision: number,
    authorize: Authorize,
  ) {
    uuid.parse(member);
    uuid.parse(id);
    sellerQuote(price);
    return this.sql.begin(async (transaction) => {
      const tx = transaction as unknown as Sql;
      return this.settleListing(tx, member, id, price, revision, authorize);
    });
  }
  /** Shared atomic settlement; caller may append its immutable request receipt
   * in the same transaction. Never opens a nested or separate transaction. */
  protected async settleListing(
    tx: Sql,
    member: string,
    id: string,
    price: number,
    revision: number,
    authorize: Authorize,
  ) {
    await tx`select pg_advisory_xact_lock(71820342)`;
    await this.control(tx, "transfers_enabled");
    const [hint] =
      await tx`select seller from commercial_billing.listings where id=${id}`;
    if (!hint || hint.seller === member) throw Error("Listing unavailable");
    await this.accounts(tx, [member, hint.seller]);
    await authorize(tx, member);
    await this.noHold(tx, member);
    await this.noHold(tx, hint.seller);
    const [l] =
      await tx`select * from commercial_billing.listings where id=${id} for update`;
    if (l.state === "SOLD" && l.buyer === member)
      return {
        id,
        price: integer(l.price),
        fee: integer(l.fee),
        net: integer(l.net),
      };
    if (
      l.state !== "OPEN" ||
      integer(l.price) !== price ||
      l.revision !== revision
    )
      throw Error("Listing changed; review again");
    const [card] =
      await tx`select c.id from commercial_billing.cards c join commercial_billing.packs p on p.id=c.pack join commercial_billing.definitions d on d.id=c.definition where c.id=${l.card} and c.owner_id=${l.seller} and not c.locked and d.rarity<>'CORE' and ${eligibleMarketPack(tx, this.environment)} for update of c`;
    if (!card) throw Error("Card unavailable");
    const quote = sellerQuote(price, l.fee_policy),
      funding = await this.spend(tx, member, price, true);
    let fee = quote.fee;
    for (const [n, part] of funding.entries()) {
      const removed = Math.min(fee, part.amount);
      fee -= removed;
      const amount = part.amount - removed;
      if (amount)
        await tx`insert into commercial_billing.lots(member_id,receipt,source,original,remaining) values(${l.seller},${part.receipt},${`closed-loop-v1:${id}:${n}`},${amount},${amount})`;
    }
    await this.journal(
      tx,
      `sale:${id}`,
      "CREDITS",
      member,
      "Credit-only card sale; seller fee policy preserved",
      null,
      [
        [`member:${member}`, -price],
        [`member:${l.seller}`, quote.net],
        ["system:sale-fees", quote.fee],
      ],
    );
    await tx`update commercial_billing.cards set owner_id=${member} where id=${l.card}`;
    await tx`insert into commercial_billing.ownership_events(card,from_member,to_member,reference) values(${l.card},${l.seller},${member},${`sale:${id}`})`;
    await tx`update commercial_billing.listings set state='SOLD',buyer=${member},fee=${quote.fee},net=${quote.net},sold_at=clock_timestamp(),funding=${tx.json(funding)} where id=${id}`;
    await this.audit(tx, member, "card-sale", id, {
      ...quote,
      seller: l.seller,
    });
    return { id, ...quote };
  }
  async resolveRecovery(
    id: string,
    revision: number,
    reason: string,
    reviewer: string,
    authorizeReviewer: (tx: Sql) => Promise<void>,
  ) {
    if (
      !/^[a-f0-9]{64}$/.test(id) ||
      !Number.isInteger(revision) ||
      reason.trim().length < 12 ||
      reason.length > 600
    )
      throw Error("Recovery review details required");
    uuid.parse(reviewer);
    return this.sql.begin(async (transaction) => {
      const tx = transaction as unknown as Sql;
      await this.control(tx);
      await authorizeReviewer(tx);
      const [hint] =
        await tx`select member_id from commercial_billing.recovery_cases where id=${id}`;
      if (!hint || hint.member_id === reviewer)
        throw Error("Independent reviewer required");
      await this.accounts(tx, [hint.member_id]);
      const [c] =
        await tx`select * from commercial_billing.recovery_cases where id=${id} for update`;
      if (c.revision !== revision || c.state !== "OPEN")
        throw Error("Review changed; reload case");
      const [receipt] =
        await tx`select state from commercial_billing.receipts where key=${c.receipt}`;
      if (receipt.state !== "REVOKED")
        throw Error(
          "Resolve provider/partial refund evidence before releasing a hold",
        );
      await tx`insert into commercial_billing.support_events(case_id,reviewer,expected_revision,reason,action) values(${id},${reviewer},${revision},${reason},'WAIVE_RECOVERY')`;
      await tx`update commercial_billing.recovery_cases set state='WAIVED',revision=revision+1 where id=${id}`;
      await this.audit(tx, reviewer, "recovery-waived", id, {
        revision,
        financialMutation: false,
      });
      return { state: "WAIVED" };
    });
  }
  async financialReport() {
    // All aggregates must describe the same committed ledger state. A purchase
    // or refund may finish between queries without mixing old receipt totals
    // with newer lot/recovery balances. Reporting never takes a write lock.
    return this.sql.begin(
      "isolation level repeatable read read only",
      async (transaction) => {
        const tx = transaction as unknown as Sql;
        const [snapshot] = await tx`select transaction_timestamp() as as_of`;
        const [money] = await tx<
          {
            purchases: number;
            gross_cents: string;
            refund_cents: string;
            review: number;
          }[]
        >`select count(*) filter(where money_recorded)::int purchases,coalesce(sum(gross_cents) filter(where money_recorded),0)::text gross_cents,coalesce(sum(coalesce(apple_net_refund_cents, refunded_cents)) filter(where money_recorded),0)::text refund_cents,count(*) filter(where state='REVIEW')::int review from commercial_billing.receipts`;
        const [credits] = await tx<
          {
            outstanding: string;
          }[]
        >`select coalesce(sum(remaining),0)::text outstanding from commercial_billing.lots`;
        const [cases] = await tx<
          {
            open_cases: number;
            exposure_credits: string;
          }[]
        >`select count(*)::int open_cases,coalesce(sum(exposure_credits),0)::text exposure_credits from commercial_billing.recovery_cases where state='OPEN'`;
        return {
          environment: this.environment,
          asOf: new Date(snapshot.as_of).toISOString(),
          ...money,
          outstandingCredits: integer(credits.outstanding),
          ...cases,
          providerPayoutReconciled: false,
          providerFees: null,
          recognizedRevenue: null,
        };
      },
    );
  }
}
