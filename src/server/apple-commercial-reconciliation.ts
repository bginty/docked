import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import type { CommercialReceipt } from "../core/commercial-billing";
import { CommercialLedger, commercialReceiptKey } from "./commercial-ledger";
import { BillingOpsMonitor } from "./billing-ops-monitor";

export type AppleCommercialNotice = {
  id: string;
  transactionId: string | null;
  type: string;
  signedAt: number;
};
type WorkerRuntime = {
  ledger: CommercialLedger;
  verifier: {
    refresh(id: string, binding: string): Promise<CommercialReceipt>;
  };
  memberActive(member: string): Promise<boolean>;
};
type Job = {
  id: string;
  receipt: string | null;
  kind: string;
  signed_at: Date | null;
  attempts: number;
};

export class AppleCommercialReconciliation {
  private readonly monitor: BillingOpsMonitor;
  constructor(private service: WorkerRuntime) {
    this.monitor = new BillingOpsMonitor(service.ledger.sql);
  }
  async enqueue(notice: AppleCommercialNotice) {
    if (
      !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(notice.id) ||
      !Number.isSafeInteger(notice.signedAt) ||
      notice.signedAt <= 0 ||
      !/^[A-Z_]{1,64}$/.test(notice.type) ||
      notice.type === "SCHEDULED" ||
      (notice.type === "TEST"
        ? notice.transactionId !== null
        : !/^\d{1,32}$/.test(notice.transactionId ?? ""))
    )
      throw Error("Invalid verified App Store notice");
    const key = notice.transactionId
      ? commercialReceiptKey("apple", notice.transactionId)
      : null;
    const inserted = await this.service.ledger
      .sql`insert into commercial_billing.apple_notification_jobs(id,receipt,kind,signed_at)
      values(${"push:" + notice.id.toLowerCase()},${key},${notice.type},${new Date(notice.signedAt)}) on conflict(id) do nothing returning id`;
    return inserted.length === 1;
  }
  private async schedule() {
    const { ledger } = this.service;
    return ledger.sql.begin(async (transaction) => {
      const tx = transaction as unknown as Sql;
      const rows =
        await tx`select key from commercial_billing.receipts where provider='apple' and environment=${ledger.environment}
        and state in ('PENDING','PURCHASED','REVOKED','REVIEW') and next_reconcile_at<=clock_timestamp()
        order by next_reconcile_at,key limit 50 for update skip locked`;
      for (const row of rows) {
        await tx`insert into commercial_billing.apple_notification_jobs(id,receipt,kind) values(${"sweep:" + randomUUID()},${row.key},'SCHEDULED')`;
        await tx`update commercial_billing.receipts set next_reconcile_at=clock_timestamp()+interval '6 hours' where key=${row.key}`;
      }
      return rows.length;
    });
  }
  private async apply(job: Job) {
    if (job.kind === "TEST") return;
    if (!job.receipt) throw Error("Missing receipt reference");
    const { ledger, verifier, memberActive } = this.service;
    const ref = await ledger.reference(job.receipt, "apple");
    if (!ref) throw Error("Awaiting member-bound receipt");
    const r = await verifier.refresh(ref.token, ref.account_binding);
    if (
      r.key !== job.receipt ||
      r.provider !== "apple" ||
      r.orderId !== ref.token ||
      r.account !== ref.account_binding
    )
      throw Error("Mismatched App Store response");
    const purchase = r.state === "PURCHASED";
    const refund = job.kind === "REFUND" || job.kind === "REVOKE";
    const providerRevoked = r.state === "REVOKED" || r.refundedCents > 0;
    if (refund && !providerRevoked) {
      // Apple may push before getTransactionInfo reflects the refund. Only an
      // already processed later reversal with a fresh non-revoked read supersedes it.
      const [later] =
        await ledger.sql`select 1 from commercial_billing.apple_notification_jobs where receipt=${job.receipt}
        and kind='REFUND_REVERSED' and signed_at>${job.signed_at} and state='done' limit 1`;
      if (purchase && later) return;
      if (r.state === "REVIEW")
        await ledger.accept(r, ref.member_id, ref.token, async () => {}, false);
      throw Error("Refund confirmation pending");
    }
    const laterConfirmedRefund = async () => {
      const [later] =
        await ledger.sql`select 1 from commercial_billing.apple_notification_jobs
        where receipt=${job.receipt} and kind in ('REFUND','REVOKE')
        and signed_at>${job.signed_at} and state='done' limit 1`;
      return Boolean(later);
    };
    let outcome = r;
    if (job.kind === "REFUND_REVERSED" && purchase && r.refundedCents === 0) {
      const eventTime = job.signed_at?.getTime();
      if (!eventTime || !r.providerAt || Date.parse(r.providerAt) < eventTime)
        throw Error("Current refund reversal evidence pending");
      // Use the signed event time for ordering. Re-reading an old notification
      // must not make it newer than a subsequent revocation in the ledger.
      outcome = {
        ...r,
        state: "REVIEW",
        reviewReason: "refund-reversed",
        providerAt: new Date(eventTime).toISOString(),
      };
    } else if (job.kind === "REFUND_REVERSED") {
      if (!providerRevoked || !(await laterConfirmedRefund()))
        throw Error("Reversal confirmation pending");
    } else if (
      purchase &&
      (ref.state === "REVOKED" || ref.appleNetRefundCents > 0)
    ) {
      // A lookup alone cannot authenticate the effective date of a refund reversal.
      throw Error("Apple refund status mismatch; signed reversal required");
    } else if (purchase && !(await memberActive(ref.member_id))) {
      outcome = { ...r, state: "REVIEW", reviewReason: "account-unavailable" };
    }
    const accepted = await ledger.accept(
      outcome,
      ref.member_id,
      ref.token,
      async () => {},
      false,
    );
    if (outcome.reviewReason === "refund-reversed") {
      // Another worker may have committed later refund evidence during refresh.
      // A discarded stale reversal can only complete as superseded with independent evidence.
      const applied = await ledger.reference(job.receipt, "apple");
      if (
        (accepted.state !== "REVIEW" ||
          applied?.state !== "REVIEW" ||
          applied.appleNetRefundCents !== 0) &&
        !(await laterConfirmedRefund())
      )
        throw Error("Later refund requires signed confirmation");
    }
    if (job.kind === "CONSUMPTION_REQUEST")
      throw new Error("Consumption response needs review");
  }
  async runOne() {
    const sql = this.service.ledger.sql,
      lease = randomUUID();
    await sql`update commercial_billing.apple_notification_jobs set state='attention',lease=null,lease_until=null
      where state='working' and lease_until<=clock_timestamp() and attempts=12`;
    const [job] = await sql<
      Job[]
    >`update commercial_billing.apple_notification_jobs set state='working',lease=${lease},lease_until=clock_timestamp()+interval '3 minutes',attempts=attempts+1
      where id=(select id from commercial_billing.apple_notification_jobs where attempts<12 and
        ((state='pending' and next_attempt_at<=clock_timestamp()) or (state='working' and lease_until<=clock_timestamp()))
        order by next_attempt_at,id limit 1 for update skip locked) returning id,receipt,kind,signed_at,attempts`;
    if (!job) return false;
    try {
      await this.apply(job);
      await sql`update commercial_billing.apple_notification_jobs set state='done',completed_at=clock_timestamp(),lease=null,lease_until=null where id=${job.id} and lease=${lease}`;
    } catch {
      const attention =
        job.attempts === 12 || job.kind === "CONSUMPTION_REQUEST";
      await sql`update commercial_billing.apple_notification_jobs set state=${attention ? "attention" : "pending"},
        next_attempt_at=clock_timestamp()+${Math.min(3600, 15 * 2 ** job.attempts)}*interval '1 second',lease=null,lease_until=null where id=${job.id} and lease=${lease}`;
      await this.monitor.record(
        job.kind.startsWith("REFUND")
          ? "refund_reconciliation_failed"
          : "reconciliation_failed",
      );
    }
    return true;
  }
  async run() {
    return this.monitor.run("reconciliation", async () => {
      const scheduled = await this.schedule();
      const attempted = (
        await Promise.all([this.runOne(), this.runOne(), this.runOne()])
      ).filter(Boolean).length;
      const [h] = await this.service.ledger
        .sql`select count(*) filter(where state='attention')::int attention,
        count(*) filter(where state='pending' and attempts>0)::int retrying,
        count(*) filter(where state in ('pending','working') and created_at<clock_timestamp()-interval '1 hour')::int overdue
        from commercial_billing.apple_notification_jobs`;
      return {
        scheduled,
        attempted,
        attention: h.attention,
        retrying: h.retrying,
        overdue: h.overdue,
        attentionRequired: Boolean(h.attention || h.retrying || h.overdue),
      };
    });
  }
}
