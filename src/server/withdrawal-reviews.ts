import "server-only";
import { z } from "zod";
import { requireAccountIdentity, requireIdentity } from "./auth";
import { db } from "./db";
import type postgres from "postgres";
import { audToCredits } from "@/core/redemption-money";
import type {
  bankSources,
  identitySources,
  holdLabels,
  matchLabels,
} from "@/core/withdrawal-document-checks";

const decisionInput = z.object({
  caseId: z.string().uuid(),
  outcome: z.enum(["verified", "identity_declined", "bank_declined"]),
});

export type WithdrawalReviewCase = {
  case_id: string;
  identity_file: string;
  beneficiary_file: string;
  mask: string;
  opened_at: Date;
  uploaded: boolean;
};

export type WithdrawalIntakeStatus = {
  accepting: boolean;
  days: number;
  submission: {
    caseId: string;
    state:
      | "pending"
      | "verified"
      | "identity_declined"
      | "bank_declined"
      | "withdrawn"
      | "expired";
  } | null;
};

async function withSession<T>(
  who: Awaited<ReturnType<typeof requireAccountIdentity>>,
  operation: (tx: postgres.TransactionSql) => Promise<T>,
) {
  return db().begin(async (tx) => {
    await tx`set local statement_timeout='8000ms'`;
    await tx`select set_config('request.jwt.claim.sub',${who.user.id},true),
      set_config('request.jwt.claims',${JSON.stringify({ sub: who.user.id, session_id: who.sessionId, aal: who.aal })},true)`;
    return operation(tx);
  });
}

export async function withdrawalIntakeStatus(
  who?: Awaited<ReturnType<typeof requireIdentity>>,
) {
  return withSession(who ?? (await requireIdentity()), async (tx) => {
    const [row] = await tx<
      { status: WithdrawalIntakeStatus }[]
    >`select private.withdrawal_intake_status() status`;
    return row.status;
  });
}

export async function submitWithdrawalEvidence(
  who: Awaited<ReturnType<typeof requireIdentity>>,
  id: string,
  bank: { holder: string; bsb: string; account: string },
  photo: Buffer,
  proof: Buffer,
) {
  return withSession(who, async (tx) => {
    const [row] = await tx<
      { id: string }[]
    >`select private.submit_withdrawal_evidence(${id}::uuid,${bank.holder},${bank.bsb},${bank.account},${photo}::bytea,${proof}::bytea) id`;
    return row.id;
  });
}

export async function openWithdrawalEvidence(
  id: string,
  kind: "identity" | "bank",
) {
  const who = await requireAccountIdentity();
  if (who.aal !== "aal2") throw Error("Reviewer MFA required");
  return withSession(who, async (tx) => {
    const [doc] = await tx<
      {
        image: Buffer;
        holder: string;
        bsb: string | null;
        account_number: string | null;
      }[]
    >`select * from private.open_withdrawal_evidence(${id}::uuid,${kind})`;
    return doc;
  });
}

export async function withdrawalReviews(
  input?: {
    caseId: string;
    outcome: string;
  },
  ticket?: string,
) {
  const decision = input === undefined ? null : decisionInput.parse(input);
  const who = await requireAccountIdentity();
  if (who.aal !== "aal2") throw Error("Reviewer MFA required");
  return withSession(who, async (tx) => {
    if (decision) {
      await tx`select private.decide_withdrawal_review(${decision.caseId}::uuid,${decision.outcome})`;
      return [];
    }
    return tx<
      WithdrawalReviewCase[]
    >`select * from private.withdrawal_review_items(${ticket ? z.string().uuid().parse(ticket) : null}::uuid)`;
  });
}

export async function withdrawDocumentSubmission(ticket: string) {
  const who = await requireIdentity();
  return withSession(
    who,
    (tx) =>
      tx`select private.abandon_withdrawal_review(${z.string().uuid().parse(ticket)}::uuid)`,
  );
}

export type ReviewHistory = {
  case_id: string;
  mask: string;
  opened_at: Date;
  decided_at: Date | null;
  outcome: string | null;
  held: boolean;
  has_images: boolean;
  abandoned: boolean;
  checks: {
    id: keyof typeof identitySources;
    bank: keyof typeof bankSources;
    matched: (keyof typeof matchLabels)[];
  } | null;
  holds: { reason: keyof typeof holdLabels; active: boolean; at: string }[];
  transfers: { request: string; transfer: string }[];
};
async function reviewerSession<T>(
  operation: (tx: postgres.TransactionSql) => Promise<T>,
) {
  const who = await requireAccountIdentity();
  if (who.aal !== "aal2") throw Error("Reviewer MFA required");
  return withSession(who, operation);
}
export function caseHistory(ticket?: string) {
  return reviewerSession(
    (tx) =>
      tx<
        ReviewHistory[]
      >`select * from private.withdrawal_case_history(${ticket ? z.string().uuid().parse(ticket) : null}::uuid)`,
  );
}
export function recordChecks(form: FormData) {
  const ticket = z.string().uuid().parse(form.get("caseId"));
  const matches = z.array(z.string()).parse(form.getAll("matched"));
  return reviewerSession(
    (tx) =>
      tx`select private.record_withdrawal_checks(${ticket}::uuid,${String(form.get("outcome"))},${String(form.get("idKind"))},${String(form.get("bankKind"))},array(select jsonb_array_elements_text(${JSON.stringify(matches)}::text::jsonb)),${String(form.get("disposition"))})`,
  );
}
export function changeHold(ticket: string, reason: string) {
  return reviewerSession(
    (tx) =>
      tx`select private.set_withdrawal_hold(${z.string().uuid().parse(ticket)}::uuid,${reason})`,
  );
}
export function linkTransfer(
  ticket: string,
  request: string,
  transfer: string,
) {
  return reviewerSession(
    (tx) =>
      tx`select private.link_withdrawal_transfer(${z.string().uuid().parse(ticket)}::uuid,${request.trim()},${transfer.trim()})`,
  );
}

export type PayoutItem = {
  id: string;
  case_id: string | null;
  credits: number | string;
  can_approve: boolean;
  verification: string;
  sources: {
    origin: string;
    provider: string;
    reference: string;
    credits: number;
    funding: string;
  }[];
  status: "pending" | "approved" | "paid" | "declined" | "cancelled";
  mask: string | null;
  created_at: Date | string;
};

type PayoutWallet = {
  requestable: number;
  available: number;
  caseId: string | null;
  mask: string | null;
  requests: Pick<
    PayoutItem,
    "id" | "credits" | "status" | "mask" | "created_at"
  >[];
};

export async function payoutWallet(
  who: Awaited<ReturnType<typeof requireIdentity>>,
) {
  return withSession(who, async (tx) => {
    const [row] = await tx<
      { wallet: PayoutWallet }[]
    >`select private.member_withdrawal_wallet() wallet`;
    return row.wallet;
  });
}

export async function submitPayout(form: FormData) {
  const who = await requireIdentity();
  const request = z.string().uuid().parse(form.get("request"));

  const amount = z
    .string()
    .regex(/^[1-9][0-9]{0,9}$/)
    .parse(form.get("credits"));
  await withSession(
    who,
    (tx) =>
      tx`select private.submit_wallet_review(${request}::uuid,${amount}::bigint)`,
  );
  return request;
}

export async function cancelPayout(form: FormData) {
  const who = await requireIdentity();
  const request = z.string().uuid().parse(form.get("request"));
  await withSession(
    who,
    (tx) => tx`select private.cancel_withdrawal_request(${request}::uuid)`,
  );
  return request;
}

export function payoutReviews(ticket?: string) {
  return reviewerSession(
    (tx) =>
      tx<
        PayoutItem[]
      >`select * from private.withdrawal_request_details(${ticket ?? null}::uuid)`,
  );
}

export function decidePayout(form: FormData) {
  const request = z.string().uuid().parse(form.get("request"));
  const decision = z.enum(["approved", "declined"]).parse(form.get("outcome"));
  return reviewerSession(
    (tx) =>
      tx`select private.decide_withdrawal_request(${request}::uuid,${decision})`,
  );
}

export function approvedPayoutBank(request: string) {
  return reviewerSession(async (tx) => {
    const [row] = await tx<
      { bank: { holder: string; bsb: string; account: string } }[]
    >`select private.approved_payout_bank(${z.string().uuid().parse(request)}::uuid) bank`;
    return row.bank;
  });
}

export function reconcilePayout(form: FormData) {
  if (form.get("matched") !== "yes") throw Error("Confirm the bank match");
  const ticket = z.string().uuid().parse(form.get("caseId"));
  const source = z
    .enum(["settled_aud_sale", "funded_aud_prize"])
    .parse(form.get("source"));
  const record = z.string().uuid().parse(form.get("record"));
  const bank = z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{3,80}$/)
    .parse(form.get("reference"));
  const cents = audToCredits(String(form.get("amount")));
  return reviewerSession(
    (tx) =>
      tx`select private.reconcile_payout(${ticket}::uuid,${source},${record}::uuid,${bank},${cents}::bigint)`,
  );
}
