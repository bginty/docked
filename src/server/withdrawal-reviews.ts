import "server-only";
import { z } from "zod";
import { requireAccountIdentity } from "./auth";
import { db } from "./db";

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
};

export async function withdrawalReviews(input?: {
  caseId: string;
  outcome: string;
}) {
  const decision = input === undefined ? null : decisionInput.parse(input);
  const who = await requireAccountIdentity();
  if (who.aal !== "aal2") throw Error("Reviewer MFA required");
  return db().begin(async (tx) => {
    await tx`set local statement_timeout='4000ms'`;
    await tx`select set_config('request.jwt.claim.sub',${who.user.id},true),
      set_config('request.jwt.claims',${JSON.stringify({ sub: who.user.id, session_id: who.sessionId, aal: who.aal })},true)`;
    if (decision) {
      await tx`select private.decide_withdrawal_review(${decision.caseId}::uuid,${decision.outcome})`;
      return [];
    }
    return tx<
      WithdrawalReviewCase[]
    >`select * from private.withdrawal_review_queue()`;
  });
}
