import "server-only";
import { z } from "zod";
import { requireAccountIdentity, requireIdentity } from "./auth";
import { db } from "./db";
import type postgres from "postgres";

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
