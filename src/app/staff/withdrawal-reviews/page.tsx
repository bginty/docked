import { redirect, notFound } from "next/navigation";
import { identity } from "@/server/auth";
import { withdrawalReviews } from "@/server/withdrawal-reviews";
import { AppShell } from "@/components/app-shell";
import { decideCase } from "./review-action";
import { z } from "zod";

export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ result?: string; case?: string }>;
}) {
  const { result, case: ticket } = await searchParams;
  if (ticket && !z.string().uuid().safeParse(ticket).success) notFound();
  const returnPath = encodeURIComponent(
    "/staff/withdrawal-reviews" + (ticket ? "?case=" + ticket : ""),
  );
  const who = await identity();
  if (!who) redirect("/app/login?next=" + returnPath);
  if (who.aal !== "aal2") redirect("/mfa?next=" + returnPath);
  const cases = await withdrawalReviews(undefined, ticket).catch(
    (error: unknown) => {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "42501"
      )
        notFound();
      throw error;
    },
  );
  return (
    <AppShell authenticated>
      <section className="identity-page">
        <h1>Withdrawal reviews</h1>
        {result === "saved" && <p role="status">Review recorded.</p>}
        {result === "retry" && (
          <p role="alert">
            Could not confirm this decision. Check your assigned cases before
            trying again.
          </p>
        )}
        {cases.length === 0 && (
          <p>
            {ticket
              ? "This case is no longer awaiting your review."
              : "You have no cases to review."}
          </p>
        )}
        {ticket && <a href="/staff/withdrawal-reviews">All assigned cases</a>}
        {cases.map((c) => (
          <article key={c.case_id} id={c.case_id}>
            <h2>Account ending {c.mask.slice(-4)}</h2>
            <p>Support case {c.case_id}</p>
            <dl>
              <dt>Identity evidence reference</dt>
              <dd>
                {c.uploaded ? (
                  <a
                    href={`/staff/withdrawal-reviews/${c.case_id}/identity`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open identity evidence
                  </a>
                ) : (
                  c.identity_file
                )}
              </dd>
              <dt>Bank ownership evidence reference</dt>
              <dd>
                {c.uploaded ? (
                  <a
                    href={`/staff/withdrawal-reviews/${c.case_id}/bank`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open bank evidence
                  </a>
                ) : (
                  c.beneficiary_file
                )}
              </dd>
            </dl>
            <form action={decideCase}>
              <input type="hidden" name="caseId" value={c.case_id} />
              <label>
                Decision
                <select name="outcome" defaultValue="" required>
                  <option value="" disabled>
                    Choose after checking both records
                  </option>
                  <option value="verified">
                    Verified identity, age 18+, Australian residency and
                    ownership of the named account
                  </option>
                  <option value="bank_declined">
                    Identity, age and residency verified. Bank ownership or name
                    match declined
                  </option>
                  <option value="identity_declined">
                    Identity, age or residency declined
                  </option>
                </select>
              </label>
              <button type="submit">Record decision</button>
            </form>
          </article>
        ))}
      </section>
    </AppShell>
  );
}
