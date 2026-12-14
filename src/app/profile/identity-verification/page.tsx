import { productName } from "../../../brand/customer-brand";
import { AppShell } from "@/components/app-shell";
import { IdentityVerification } from "@/components/identity-verification";
import { requireIdentity } from "@/server/auth";
import { FantasyLoadError } from "@/components/fantasy-load-error";
import { WithdrawalDocumentForm } from "@/components/withdrawal-document-form";
import { withdrawalIntakeStatus } from "@/server/withdrawal-reviews";
import { withdrawSubmission } from "./withdraw-action";
import { randomUUID } from "node:crypto";
export const dynamic = "force-dynamic";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ result?: string }>;
}) {
  let who: Awaited<ReturnType<typeof requireIdentity>>;
  try {
    who = await requireIdentity();
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return (
      <FantasyLoadError
        authRequired={message === "Authentication required"}
        mfaRequired={message === "Privileged MFA required"}
      />
    );
  }
  if (
    process.env.APP_ENV === "production" &&
    process.env.DOCKED_REDEMPTION_LOCAL !== "true"
  ) {
    const data = await withdrawalIntakeStatus(who).catch(() => null);
    if (!data)
      return (
        <AppShell authenticated>
          <section>
            <h1>Withdrawal verification</h1>
            <p>
              We couldn’t load your case. Reload this page or contact{" "}
              <a href="mailto:support@docked.com.au">{productName} Support</a> with
              your case reference.
            </p>
          </section>
        </AppShell>
      );
    const current = data.submission;
    return (
      <AppShell authenticated>
        <section className="identity-page">
          <h1>Withdrawal verification</h1>
          {(await searchParams).result === "retry" && (
            <p role="alert">
              We couldn’t confirm the cancellation. Check your case status
              below.
            </p>
          )}
          {current && (
            <div role="status">
              <h2>
                {
                  {
                    pending: "Pending verification",
                    verified: "Verification approved",
                    identity_declined: "Identity verification declined",
                    bank_declined: "Bank verification declined",
                    expired: "Submission expired",
                    withdrawn: "Submission withdrawn",
                  }[current.state]
                }
              </h2>
              <p>
                {
                  {
                    pending:
                      "Documents received. Your case is awaiting review.",
                    verified: "Your identity and bank account were verified.",
                    identity_declined:
                      "Your identity check was declined. Contact support if you need help or submit corrected documents.",
                    bank_declined:
                      "Your bank ownership check was declined. Check the account details before resubmitting.",
                    expired: "Your previous upload expired before review.",
                    withdrawn:
                      "You withdrew this submission. You can submit a new case when you’re ready.",
                  }[current.state]
                }
              </p>
              <p>Case reference {current.caseId}</p>
              {current.state === "verified" && (
                <a href="/profile/withdrawals">
                  View withdrawal balance and requests
                </a>
              )}
              {current.state === "pending" && (
                <a href="/profile/identity-verification">Refresh status</a>
              )}
              {current.state === "pending" && (
                <details>
                  <summary>Withdraw this submission</summary>
                  <form action={withdrawSubmission}>
                    <p>
                      Barry will stop reviewing this case. {productName} removes the
                      working images after {data.days} days unless a hold
                      applies.
                    </p>
                    <input type="hidden" name="caseId" value={current.caseId} />
                    <label>
                      <input
                        type="checkbox"
                        name="confirm"
                        value="yes"
                        required
                      />{" "}
                      I want to withdraw this submission.
                    </label>
                    <button className="button" type="submit">
                      Confirm withdrawal of documents
                    </button>
                  </form>
                </details>
              )}
            </div>
          )}
          {current?.state !== "pending" &&
            current?.state !== "verified" &&
            (data.accepting ? (
              <WithdrawalDocumentForm days={data.days} caseId={randomUUID()} />
            ) : (
              <p>
                Document submissions are currently closed. Contact{" "}
                <a href="mailto:support@docked.com.au">{productName} Support</a> about
                an existing request.
              </p>
            ))}
        </section>
      </AppShell>
    );
  }
  return (
    <AppShell authenticated>
      <IdentityVerification />
    </AppShell>
  );
}
