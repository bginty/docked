import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import type { CommercialReceipt } from "../src/core/commercial-billing";
import type { CommercialLedger } from "../src/server/commercial-ledger";
import { AppleCommercialReconciliation } from "../src/server/apple-commercial-reconciliation";

/** Called only by the existing loopback-only disposable commercial fixture. */
export async function verifyAppleJobs(
  db: Sql,
  ledger: CommercialLedger,
  r: CommercialReceipt,
) {
  const member = randomUUID(),
    binding = r.account,
    id = r.orderId!;
  let current = r,
    unavailable = false,
    reads = 0;
  let delayOneRead:
    ((snapshot: CommercialReceipt) => Promise<CommercialReceipt>) | undefined;
  const worker = new AppleCommercialReconciliation({
    ledger,
    memberActive: async () => true,
    verifier: {
      refresh: async (token, account) => {
        assert.equal(token, id);
        assert.equal(account, binding);
        reads++;
        if (unavailable) throw Error("Synthetic transient provider outage");
        if (delayOneRead) {
          const read = delayOneRead;
          delayOneRead = undefined;
          return read(current);
        }
        return current;
      },
    },
  });
  const base = Date.now(),
    at = (n: number) => new Date(base + n).toISOString();
  const notice = (
    type: string,
    offset: number,
    transactionId: string | null = id,
  ) => ({ type, signedAt: base + offset, transactionId, id: randomUUID() });
  const state = async (key: string) =>
    (
      await db`select state from commercial_billing.apple_notification_jobs where id=${"push:" + key}`
    )[0].state;
  const test = notice("TEST", 0, null);
  const writes = await Promise.all(
    Array.from({ length: 12 }, () => worker.enqueue(test)),
  );
  assert.equal(writes.filter(Boolean).length, 1);
  await Promise.all([worker.runOne(), worker.runOne(), worker.runOne()]);
  assert.equal(await state(test.id), "done");
  assert.equal(reads, 0);
  const unknown = notice("ONE_TIME_CHARGE", 0, "100000000098765");
  await worker.enqueue(unknown);
  await worker.runOne();
  assert.equal(await state(unknown.id), "pending");
  assert.equal(reads, 0);
  assert.equal(
    (
      await db`select count(*)::int n from commercial_billing.receipts where order_id=${unknown.transactionId}`
    )[0].n,
    0,
  );

  await ledger.accept(r, member, id, async () => {});
  const refund = notice("REFUND", 200);
  await worker.enqueue(refund);
  await worker.runOne(); // Apple's API still reports purchased.
  assert.equal(await state(refund.id), "pending");
  current = {
    ...r,
    state: "REVOKED",
    refundedCents: r.product.audCents,
    providerAt: at(201),
  };
  const due = async (key: string) =>
    db`update commercial_billing.apple_notification_jobs set next_attempt_at=now() where id=${"push:" + key}`;
  await due(refund.id);
  await worker.runOne();
  assert.equal(await state(refund.id), "done");
  assert.equal((await ledger.wallet(member)).spendable, 0);
  const reversal = notice("REFUND_REVERSED", 300);
  await worker.enqueue(reversal);
  await worker.runOne();
  assert.equal(await state(reversal.id), "pending");
  current = { ...r, providerAt: at(350) };
  await due(reversal.id);
  await worker.runOne();
  assert.equal(await state(reversal.id), "done");
  const stale = notice("REFUND", 250);
  await worker.enqueue(stale);
  await worker.runOne();
  assert.equal(await state(stale.id), "done");
  const [receipt] =
    await db`select state,apple_net_refund_cents from commercial_billing.receipts where key=${r.key}`;
  assert.equal(receipt.state, "REVIEW");
  assert.equal(Number(receipt.apple_net_refund_cents), 0);
  assert.equal((await ledger.wallet(member)).spendable, 0);

  await db`update commercial_billing.receipts set next_reconcile_at=clock_timestamp()+interval '1 day' where provider='apple'`;
  await db`update commercial_billing.receipts set next_reconcile_at=now() where key=${r.key}`;
  unavailable = true;
  const failed = await worker.run();
  assert.equal(failed.scheduled, 1);
  assert.equal(failed.attentionRequired, true);
  const [scheduled] =
    await db`select id,state,attempts from commercial_billing.apple_notification_jobs where kind='SCHEDULED' and receipt=${r.key}`;
  assert.equal(scheduled.state, "pending");
  assert.equal(scheduled.attempts, 1);
  unavailable = false;
  current = {
    ...r,
    state: "REVOKED",
    refundedCents: r.product.audCents,
    providerAt: at(500),
  };
  await db`update commercial_billing.apple_notification_jobs set next_attempt_at=now() where id=${scheduled.id}`;
  await worker.runOne();
  assert.equal(
    (
      await db`select state from commercial_billing.apple_notification_jobs where id=${scheduled.id}`
    )[0].state,
    "done",
  );
  assert.equal(
    (
      await db`select state from commercial_billing.receipts where key=${r.key}`
    )[0].state,
    "REVOKED",
  );
  // A subsequent lookup may show no refund while its signed reversal was missed.
  // Surface the inconsistency without recording cash, granting credits or releasing a hold.
  const countJournals = async () =>
    (
      await db`select count(*)::int n from commercial_billing.journals where receipt=${r.key}`
    )[0].n;
  const journalsBefore = await countJournals();
  current = { ...r, providerAt: at(600) };
  await db`update commercial_billing.receipts set next_reconcile_at=now() where key=${r.key}`;
  const mismatch = await worker.run();
  assert.equal(mismatch.attentionRequired, true);
  assert.equal(
    (
      await db`select count(*)::int n from commercial_billing.apple_notification_jobs
      where kind='SCHEDULED' and receipt=${r.key} and state='pending' and attempts>0`
    )[0].n,
    1,
  );
  const [retained] =
    await db`select state,apple_net_refund_cents from commercial_billing.receipts where key=${r.key}`;
  assert.equal(retained.state, "REVOKED");
  assert.equal(Number(retained.apple_net_refund_cents), r.product.audCents);
  assert.equal((await ledger.wallet(member)).spendable, 0);
  assert.equal(await countJournals(), journalsBefore);
  const delayedReversal = notice("REFUND_REVERSED", 650);
  await db`update commercial_billing.apple_notification_jobs
    set next_attempt_at=clock_timestamp()+interval '1 day' where state='pending'`;
  current = { ...r, providerAt: at(800) };
  let started!: () => void;
  let resume!: () => void;
  const reading = new Promise<void>((resolve) => {
    started = resolve;
  });
  const release = new Promise<void>((resolve) => {
    resume = resolve;
  });
  delayOneRead = async (snapshot) => {
    started();
    await release;
    return snapshot;
  };
  await worker.enqueue(delayedReversal);
  const inFlight = worker.runOne();
  await reading;
  const secondRefund: CommercialReceipt = {
    ...r,
    state: "REVOKED",
    refundedCents: r.product.audCents,
    providerAt: at(750),
  };
  try {
    await ledger.accept(secondRefund, member, id, async () => {}, false);
  } finally {
    resume();
  }
  await inFlight;
  assert.equal(await state(delayedReversal.id), "pending");
  assert.equal((await ledger.reference(r.key, "apple"))?.state, "REVOKED");
  assert.equal(await countJournals(), journalsBefore);
  const confirmedSecondRefund = notice("REFUND", 700);
  current = secondRefund;
  await worker.enqueue(confirmedSecondRefund);
  await worker.runOne();
  assert.equal(await state(confirmedSecondRefund.id), "done");
  await due(delayedReversal.id);
  current = { ...r, providerAt: at(800) };
  await worker.runOne();
  assert.equal(await state(delayedReversal.id), "done");
  assert.equal((await ledger.reference(r.key, "apple"))?.state, "REVOKED");
  assert.equal(await countJournals(), journalsBefore);
  await db`update commercial_billing.apple_notification_jobs set state='working',attempts=12,lease=${randomUUID()},lease_until=clock_timestamp()-interval '1 second' where id=${"push:" + unknown.id}`;
  await worker.runOne();
  assert.equal(await state(unknown.id), "attention");
  for (const role of ["anon", "authenticated", "service_role"]) {
    const [privilege] =
      await db`select has_table_privilege(${role},'commercial_billing.apple_notification_jobs','select') as allowed`;
    assert.equal(privilege.allowed, false);
  }
  assert.equal(
    (
      await db`select count(*)::int n from commercial_billing.apple_notification_jobs where receipt=(select key from commercial_billing.receipts where provider='google' limit 1)`
    )[0].n,
    0,
  );
}
