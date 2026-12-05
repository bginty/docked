import { AppShell } from "@/components/app-shell";
import { Withdrawals } from "@/components/withdrawals";
import { requireIdentity } from "@/server/auth";
import {
  payoutWallet,
  withdrawalIntakeStatus,
} from "@/server/withdrawal-reviews";
import { cancelWithdrawal, requestWithdrawal } from "./request-action";
import { randomUUID } from "node:crypto";
import { formatAud } from "@/core/redemption-money";
import { FantasyLoadError } from "@/components/fantasy-load-error";
export const dynamic = "force-dynamic";
export default async function WithdrawalPage({
  searchParams,
}: {
  searchParams: Promise<{ result?: string; request?: string }>;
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
    const [wallet, intake] = await Promise.all([
      payoutWallet(who),
      withdrawalIntakeStatus(who),
    ]).catch(() => [null, null] as const);
    const { result, request } = await searchParams;
    const submitted = wallet?.requests.find((item) => item.id === request);
    return (
      <AppShell authenticated>
        <section className="identity-page">
          <h1>Withdrawals</h1>
          {!wallet || !intake ? (
            <p role="alert">
              Your withdrawal balance couldn’t be loaded.{" "}
              <a href="/profile/withdrawals">Try again</a>.
            </p>
          ) : (
            <>
              <h2>
                {wallet.requestable.toLocaleString("en-AU")} credits available
                to request
              </h2>
              <p>
                Support checks your identity, bank account and where the credits
                came from. Settled AUD sales and funded cash prizes can be paid
                out. Support can review store-funded credits, but those credits
                remain for in-app spending.
              </p>
              {result === "received" && submitted?.status === "pending" && (
                <p role="status">
                  Request received. Your credits are reserved for support to
                  review.
                </p>
              )}
              {result === "cancelled" && submitted?.status === "cancelled" && (
                <p role="status">
                  Withdrawal cancelled. The hold on your credits has been
                  released.
                </p>
              )}
              {result === "decided" && (
                <p role="status">
                  This request has already been reviewed. Its final status is
                  shown below.
                </p>
              )}
              {result === "balance" && (
                <p role="alert">
                  That amount exceeds the credits currently available to
                  request.
                </p>
              )}
              {result === "verification" && (
                <p role="alert">
                  This account is currently unable to submit a withdrawal
                  request.
                </p>
              )}
              {result === "check" && (
                <p role="alert">
                  We couldn’t confirm the request. Check your request history
                  before trying again.
                </p>
              )}
              {intake.submission?.state === "pending" ? (
                <p>
                  Pending verification.{" "}
                  <a href="/profile/identity-verification">View your case</a>
                </p>
              ) : wallet.caseId ? (
                <p>
                  Verification approved · Bank account ending{" "}
                  {wallet.mask?.slice(-4)}
                </p>
              ) : (
                <p>
                  <a href="/profile/identity-verification">
                    Check your identity and bank verification
                  </a>
                </p>
              )}
              {wallet.requestable > 0 && (
                <form action={requestWithdrawal} className="identity-form">
                  <input type="hidden" name="request" value={randomUUID()} />
                  <p>
                    {formatAud(wallet.available)} currently has confirmed cash
                    funding.
                  </p>
                  <label>
                    Credits to withdraw{" "}
                    <input
                      type="number"
                      name="credits"
                      inputMode="numeric"
                      min="1"
                      step="1"
                      max={wallet.requestable}
                      required
                    />
                  </label>
                  <p>
                    100 eligible credits = A$1. Your requested credits are held
                    while Support reviews them. A decline releases the hold.
                  </p>
                  <button className="button primary" type="submit">
                    Request withdrawal
                  </button>
                </form>
              )}
              {wallet.requests.length > 0 && (
                <section>
                  <h2>Recent withdrawal requests</h2>
                  {wallet.requests.map((r) => (
                    <article key={r.id}>
                      <strong>
                        {formatAud(Number(r.credits))} ·{" "}
                        {
                          {
                            pending: "Pending review",
                            approved: "Approved",
                            declined: "Declined",
                            cancelled: "Cancelled by you",
                          }[r.status]
                        }
                      </strong>
                      <p>
                        {r.mask
                          ? "Account ending " + r.mask.slice(-4) + " · "
                          : ""}
                        {new Date(r.created_at).toLocaleDateString("en-AU", {
                          timeZone: "Australia/Sydney",
                        })}
                      </p>
                      <p>Request {r.id}</p>
                      {r.status === "pending" && (
                        <form action={cancelWithdrawal}>
                          <input type="hidden" name="request" value={r.id} />
                          <button className="button" type="submit">
                            Cancel withdrawal
                          </button>
                        </form>
                      )}
                    </article>
                  ))}
                </section>
              )}
            </>
          )}
        </section>
      </AppShell>
    );
  }
  return (
    <AppShell authenticated>
      <Withdrawals />
    </AppShell>
  );
}
