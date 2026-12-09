import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres from "postgres";
import {
  commercialAppleProducts,
  appleProductsWithHighValue,
  appleHighValueApproval,
  standingAppleCreditSales,
  commercialPolicyVersion,
  commercialProducts,
  type CommercialReceipt,
} from "../src/core/commercial-billing";
import {
  commercialReceiptKey,
  CommercialLedger,
} from "../src/server/commercial-ledger";
import { CommercialReconciliation } from "../src/server/commercial-reconciliation";
import { eligibleMarketLot } from "../src/server/market-funding";
import { verifyAppleJobs } from "./apple-notification-queue-postgres";

const url = new URL(process.env.COMMERCIAL_ACCEPTANCE_DB ?? "");
if (url.hostname !== "127.0.0.1" || url.pathname !== "/commercial_acceptance")
  throw Error("Disposable loopback fixture required");
const db = postgres(url.toString(), { max: 5, onnotice: () => {} });
const runtime = postgres(url.toString(), {
  max: 5,
  connection: { role: "docked_commercial_app" },
  onnotice: () => {},
});
const ledger = new CommercialLedger(runtime, "acceptance", {
  active: "test",
  values: { test: randomBytes(32) },
});
const member = randomUUID(),
  binding = randomUUID(),
  allow = async () => {};
const read = (file: string) =>
  readFileSync("supabase/migrations/" + file, "utf8");
let count = 0;
async function check(name: string, run: () => Promise<void>) {
  await run();
  console.log("PASS", ++count, name);
}
const start = Date.now();
const at = (minute: number) => new Date(start + minute * 60_000).toISOString();
function purchase(
  id: string,
  product = commercialAppleProducts[0],
): CommercialReceipt {
  return {
    provider: "apple",
    key: commercialReceiptKey("apple", id),
    account: binding,
    environment: "acceptance",
    product,
    state: "PURCHASED",
    consumed: false,
    paid: true,
    orderId: id,
    grossCents: product.audCents,
    taxCents: null,
    refundedCents: 0,
    providerAt: at(0),
  };
}
const accept = (r: CommercialReceipt, who = member, newCheckout = true) =>
  ledger.accept(r, who, r.orderId!, allow, newCheckout);
const initial = purchase("100000000000001");
async function main() {
  try {
    await db.unsafe(
      "create role anon; create role authenticated; create role service_role",
    );
    await db.unsafe(read("20261101120754_commercial_google_ledger.sql"));
    await db.unsafe(read("20261121062000_affordable_credit_products.sql"));
    await db`update commercial_billing.control set environment='acceptance'`;
    const googleProduct = commercialProducts[0],
      googleKey = commercialReceiptKey("google", "google-fixture");
    await db`insert into commercial_billing.accounts(member_id) values(${member})`;
    await db`insert into commercial_billing.receipts(key,member_id,account_binding,environment,product,state,encrypted_reference) values(${googleKey},${member},${"a".repeat(64)},'acceptance',${db.json(googleProduct)},'PENDING','fixture')`;
    const [before] =
      await db`select * from commercial_billing.receipts where key=${googleKey}`;
    await db.unsafe(read("20261124150000_apple_commercial_receipts.sql"));
    // Install the original purchaser predicate and its real grants without creating a listing.
    const eligibility = read(
      "20261123065500_purchaser_market_transfers.sql",
    ).match(
      /create function commercial_billing\.market_purchaser\(member uuid\)[\s\S]+?grant execute on function commercial_billing\.market_purchaser\(uuid\) to docked_commercial_app;/,
    );
    assert(eligibility);
    await db.unsafe(eligibility[0]);
    const trading = async () => {
      const [result] =
        await runtime`select commercial_billing.market_purchaser(${member}::uuid) allowed,
        exists(select 1 from commercial_billing.lots l where l.member_id=${member} and l.remaining>0 and ${eligibleMarketLot(runtime, "acceptance")}) funded`;
      return [result.allowed, result.funded];
    };
    assert.deepEqual(await trading(), [false, false]);
    await check(
      "migration preserves all existing Google fields and leaves every Apple SKU disabled",
      async () => {
        const [{ provider, apple_net_refund_cents, ...after }] =
          await db`select * from commercial_billing.receipts where key=${googleKey}`;
        assert.deepEqual(after, before);
        assert.equal(provider, "google");
        assert.equal(apple_net_refund_cents, null);
        const products =
          await db`select id, approved from commercial_billing.products where id like 'au.com.docked.%' order by id`;
        assert.equal(products.length, 4);
        assert(products.every((p) => !p.approved));
      },
    );
    await db.begin(tx => tx.unsafe(read("20261210000000_apple_high_value_credit_products.sql")));
    const approvals = {
      ...Object.fromEntries(
        [
          "owner",
          "legal",
          "googlePlay",
          "privacy",
          "retention",
          "refundRecovery",
          "playerRights",
          "supplyReconciliation",
        ].map((k) => [k, "isolated-fixture"]),
      ),
      validUntil: "2099-01-01T00:00:00Z",
      withdrawals: false,
      prizes: false,
      paidEntry: false,
      nba: false,
    };
    await db`update commercial_billing.control set environment='acceptance',sales_enabled=true,policy_version=${commercialPolicyVersion},approvals=${db.json(approvals)}`;
    await check(
      "runtime cannot activate products or accept unapproved purchases",
      async () => {
        await assert.rejects(
          runtime`update commercial_billing.products set approved=true`,
          /permission denied/,
        );
        await assert.rejects(accept(initial), /activation pending/);
      },
    );
    await db`update commercial_billing.products set approved=true`;
    await check(
      "each store exposes only its four approved products",
      async () => {
        for (const provider of ["apple", "google"] as const) {
          const offers = await ledger.checkout(member, allow, provider);
          const configured =
            provider === "apple" ? commercialAppleProducts : commercialProducts;
          assert.deepEqual(
            offers.map((p) => p.id).sort(),
            configured.map((p) => p.id).sort(),
          );
        }
      },
    );
    await check(
      "unknown notification and wrong provider, environment, transaction or product fail",
      async () => {
        await assert.rejects(
          accept(initial, member, false),
          /Unbound notification/,
        );
        await assert.rejects(accept({ ...initial, environment: "commercial" }));
        await assert.rejects(accept({ ...initial, product: googleProduct }));
        await assert.rejects(accept({ ...initial, provider: "google" }));
        await assert.rejects(accept({ ...initial, orderId: "123" }));
        await assert.rejects(accept({ ...initial, paid: false }));
        await assert.rejects(accept({ ...initial, account: "a".repeat(64) }));
      },
    );
    await check(
      "concurrent Apple product fulfilment and account-bound replay credit exactly once",
      async () => {
        const results = await Promise.all([accept(initial), accept(initial)]);
        assert.equal(results.filter((r) => r.duplicateObservation).length, 1);
        assert.deepEqual(await trading(), [true, true]);
        assert.equal(
          (await ledger.wallet(member)).spendable,
          initial.product.credits,
        );
        assert.equal(
          (await ledger.reference(initial.key, "apple"))?.token,
          initial.orderId,
        );
        assert.equal(await ledger.reference(initial.key), null);
        await assert.rejects(accept(initial, randomUUID()), /bound to another/);
        await assert.rejects(
          accept({ ...initial, account: randomUUID() }),
          /bound to another/,
        );
        await assert.rejects(
          accept({ ...initial, product: commercialAppleProducts[1] }),
          /bound to another/,
        );
        await assert.rejects(
          runtime`update commercial_billing.receipts set provider='google' where key=${initial.key}`,
          /immutable/,
        );
      },
    );
    await check(
      "all Apple tiers grant their declared amount, no Google consume or periodic job is created for Apple",
      async () => {
        for (const [i, p] of commercialAppleProducts.slice(1).entries()) {
          const who = randomUUID();
          await accept(purchase(String(20000 + i), p), who);
          assert.equal((await ledger.wallet(who)).spendable, p.credits);
        }
        const worker = new CommercialReconciliation(
          ledger,
          {
            verify: async () => {
              throw Error("unexpected Google request");
            },
            consume: async () => {
              throw Error("unexpected Google consumption");
            },
          },
          async () => true,
        );
        assert.equal(await worker.schedule(), 1);
        const jobs = await db`select receipt from commercial_billing.jobs`;
        assert.deepEqual(
          jobs.map((j) => j.receipt),
          [googleKey],
        );
        assert.equal(
          await worker.acknowledgeReceipt(initial.key, member),
          false,
        );
      },
    );
    const refunded: CommercialReceipt = {
      ...initial,
      state: "REVOKED",
      refundedCents: initial.product.audCents,
      providerAt: at(1),
    };
    const reversed: CommercialReceipt = {
      ...initial,
      state: "REVIEW",
      reviewReason: "refund-reversed",
      providerAt: at(2),
    };
    await check(
      "full confirmed refund removes unspent credits once and journals to Apple",
      async () => {
        await accept(refunded);
        await accept(refunded);
        assert.deepEqual(await trading(), [false, false]);
        assert.equal((await ledger.wallet(member)).balance, 0);
        const rows =
          await db`select actor from commercial_billing.journals where receipt=${initial.key}`;
        assert.equal(rows.length, 4);
        assert(rows.every((j) => j.actor === "apple-verifier"));
        const sums =
          await db`select l.account,sum(l.amount)::int total from commercial_billing.lines l join commercial_billing.journals j on j.id=l.journal where j.receipt=${initial.key} and l.account like 'provider:%' group by 1`;
        assert.deepEqual(Array.from(sums), [
          { account: "provider:apple:receivable", total: 0 },
        ]);
      },
    );
    await check(
      "refund reversal is booked once and held for member remedy; late refund and purchase do not undo it",
      async () => {
        await accept(reversed);
        await accept(reversed);
        await accept(refunded);
        await accept(initial);
        const wallet = await ledger.wallet(member);
        assert.equal(wallet.spendable, 0);
        assert.equal(wallet.reviewRequired, true);
        const [receipt] =
          await db`select state,refunded_cents,apple_net_refund_cents from commercial_billing.receipts where key=${initial.key}`;
        assert.equal(receipt.state, "REVIEW");
        assert.equal(Number(receipt.refunded_cents), initial.product.audCents);
        assert.equal(Number(receipt.apple_net_refund_cents), 0);
        const [lines] =
          await db`select sum(l.amount)::int total from commercial_billing.lines l join commercial_billing.journals j on j.id=l.journal where l.account='provider:apple:receivable' and j.receipt=${initial.key}`;
        assert.equal(lines.total, initial.product.audCents);
        assert.equal(Number((await ledger.financialReport()).refund_cents), 0);
      },
    );
    await check(
      "a subsequent authoritative refund is booked once without clearing the prior hold",
      async () => {
        const newer = { ...refunded, providerAt: at(3) };
        await accept(newer);
        await accept(newer);
        await accept(reversed);
        const wallet = await ledger.wallet(member);
        assert.equal(wallet.spendable, 0);
        assert.equal(wallet.reviewRequired, true);
        assert.equal(
          Number((await ledger.financialReport()).refund_cents),
          initial.product.audCents,
        );
      },
    );
    await check(
      "refund after partial spend preserves history and holds only outstanding exposure",
      async () => {
        const who = randomUUID(),
          r = purchase("100000000000008");
        await accept(r, who);
        await db`update commercial_billing.lots set remaining=remaining-100 where receipt=${r.key}`;
        await accept(
          {
            ...r,
            state: "REVOKED",
            refundedCents: r.product.audCents,
            providerAt: at(1),
          },
          who,
          false,
        );
        assert.equal((await ledger.wallet(who)).spendable, 0);
        const [c] =
          await db`select state,exposure_credits from commercial_billing.recovery_cases where receipt=${r.key}`;
        assert.equal(c.state, "OPEN");
        assert.equal(Number(c.exposure_credits), 100);
        assert.equal(
          (await db`select count(*)::int n from commercial_billing.cards`)[0].n,
          0,
        );
      },
    );
    await check(
      "reviewed or cancelled Apple credits remain unavailable after a separate hold waiver",
      async () => {
        for (const state of ["REVIEW", "CANCELLED"] as const) {
          const who = randomUUID();
          const r = purchase(state === "REVIEW" ? "30001" : "30002");
          await accept(r, who);
          await accept({ ...r, state, providerAt: at(1) }, who, false);
          assert.equal((await ledger.wallet(who)).reviewRequired, true);
          // Simulate a completed restricted support decision. The receipt still
          // needs a positive provider result before this funding can be spent.
          await db`update commercial_billing.recovery_cases set state='WAIVED' where receipt=${r.key}`;
          const wallet = await ledger.wallet(who);
          assert.equal(wallet.reviewRequired, false);
          assert.equal(wallet.spendable, 0);
          assert.equal(wallet.balance, r.product.credits);
        }
      },
    );
    await check(
      "historical Google consumer records still grant, queue and refund on Google's own journals",
      async () => {
        const who = randomUUID(),
          token = "google-reference-for-equivalence";
        const r: CommercialReceipt = {
          ...initial,
          provider: "google",
          key: commercialReceiptKey("google", token),
          account: "b".repeat(64),
          product: googleProduct,
          orderId: "GPA.1234-5678-9000",
          grossCents: googleProduct.audCents,
        };
        await ledger.accept(r, who, token, allow);
        assert.equal(
          (await ledger.wallet(who)).spendable,
          googleProduct.credits,
        );
        assert.equal(
          (
            await db`select kind from commercial_billing.jobs where receipt=${r.key}`
          )[0].kind,
          "consume",
        );
        await ledger.accept(
          {
            ...r,
            state: "REVOKED",
            refundedCents: googleProduct.audCents,
            providerAt: at(1),
          },
          who,
          token,
          allow,
          false,
        );
        assert.equal((await ledger.wallet(who)).spendable, 0);
        const acts =
          await db`select distinct actor from commercial_billing.journals where receipt=${r.key}`;
        assert.deepEqual(
          acts.map((x) => x.actor),
          ["google-verifier"],
        );
      },
    );
    await check("high-value offers require approval, credit once, and reconcile after withdrawal", async () => {
      const who = randomUUID();
      const tiers = appleProductsWithHighValue.slice(commercialAppleProducts.length);
      await assert.rejects(accept(purchase("70000000001", tiers[0]), who), /activation pending/);
      await db`update commercial_billing.control set approvals=approvals||${db.json({appleCreditSales: standingAppleCreditSales, appleAdditionalCreditSales: appleHighValueApproval})}::jsonb where id`;
      assert.equal((await ledger.checkout(who, allow, "apple")).length, 6);
      const receipts = tiers.map((tier, index) => purchase(String(70000000001 + index), tier));
      for (const receipt of receipts) {
        const results = await Promise.all([accept(receipt, who), accept(receipt, who)]);
        assert.equal(results.filter(result => result.duplicateObservation).length, 1);
      }
      assert.equal((await ledger.wallet(who)).spendable, 75000);
      await db`update commercial_billing.control set approvals=approvals-'appleAdditionalCreditSales' where id`;
      assert.equal((await ledger.checkout(who, allow, "apple")).length, 4);
      for (const r of receipts) await accept({...r, state:"REVOKED", refundedCents:r.product.audCents, providerAt:at(3)}, who, false);
      assert.equal((await ledger.wallet(who)).spendable, 0);
    });
    await db.unsafe(read("20261124150100_apple_notification_jobs.sql"));
    await check(
      "private Apple queue handles duplicate, stale, missing or delayed push, outage, retry and terminal lease without cross-store access",
      async () => {
        await verifyAppleJobs(db, ledger, purchase("100000000077779"));
      },
    );
  } finally {
    await runtime.end();
    await db.end();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
