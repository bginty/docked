import { AppShell } from "@/components/app-shell";
import { Withdrawals } from "@/components/withdrawals";
import { requireIdentity } from "@/server/auth";
import {
  payoutWallet,
  withdrawalIntakeStatus,
} from "@/server/withdrawal-reviews";
import { requestWithdrawal } from "./request-action";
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
                {wallet.available.toLocaleString("en-AU")} withdrawable credits
                · {formatAud(wallet.available)}
              </h2>
              <p>
                Settled AUD card sales and funded cash prizes count towards this
                balance. App Store and Google Play top-ups are for in-app spending only.
              </p>
              {result === "received" && submitted?.status === "pending" && (
                <p role="status">
                  Request received. Your credits are reserved for support to
                  review.
                </p>
              )}
              {result === "balance" && (
                <p role="alert">
                  That amount exceeds your available withdrawal balance.
                </p>
              )}
              {result === "verification" && (
                <p role="alert">
                  Check your verification and bank account before requesting a
                  withdrawal.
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
              {wallet.caseId && wallet.available > 0 && (
                <form action={requestWithdrawal} className="identity-form">
                  <input type="hidden" name="request" value={randomUUID()} />
                  <input type="hidden" name="caseId" value={wallet.caseId} />
                  <label>
                    Credits to withdraw{" "}
                    <input
                      type="number"
                      name="credits"
                      inputMode="numeric"
                      min="1"
                      step="1"
                      max={wallet.available}
                      required
                    />
                  </label>
                  <p>
                    100 credits = A$1. Docked will reserve the amount and notify
                    support. A declined request returns the credits to your
                    available balance.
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
                          }[r.status]
                        }
                      </strong>
                      <p>
                        Account ending {r.mask.slice(-4)} ·{" "}
                        {new Date(r.created_at).toLocaleDateString("en-AU", {
                          timeZone: "Australia/Sydney",
                        })}
                      </p>
                      <p>Request {r.id}</p>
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
