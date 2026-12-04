import { AppShell } from "@/components/app-shell";
import { IdentityVerification } from "@/components/identity-verification";
import { requireIdentity } from "@/server/auth";
import { FantasyLoadError } from "@/components/fantasy-load-error";
import { WithdrawalDocumentForm } from "@/components/withdrawal-document-form";
import { withdrawalIntakeStatus } from "@/server/withdrawal-reviews";
export const dynamic = "force-dynamic";
export default async function Page() {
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
              <a href="mailto:support@docked.com.au">Docked Support</a> with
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
          {current && (
            <div role="status">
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
                  }[current.state]
                }
              </p>
              <p>Case reference {current.caseId}</p>
            </div>
          )}
          {current?.state !== "pending" &&
            current?.state !== "verified" &&
            (data.accepting ? (
              <WithdrawalDocumentForm days={data.days} />
            ) : (
              <p>
                Document submissions are currently closed. Contact{" "}
                <a href="mailto:support@docked.com.au">Docked Support</a> about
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
