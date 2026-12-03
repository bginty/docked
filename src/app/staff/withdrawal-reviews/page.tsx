import { redirect, notFound } from "next/navigation";
import { identity } from "@/server/auth";
import { withdrawalReviews } from "@/server/withdrawal-reviews";
import { AppShell } from "@/components/app-shell";
import { decideCase } from "./review-action";

export const dynamic = "force-dynamic";
const returnPath = "%2Fstaff%2Fwithdrawal-reviews";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ result?: string }>;
}) {
  const who = await identity();
  if (!who) redirect("/app/login?next=" + returnPath);
  if (who.aal !== "aal2") redirect("/mfa?next=" + returnPath);
  const cases = await withdrawalReviews().catch((error: unknown) => {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "42501"
    )
      notFound();
    throw error;
  });
  const { result } = await searchParams;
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
        {cases.length === 0 && <p>You have no cases to review.</p>}
        {cases.map((c) => (
          <article key={c.case_id}>
            <h2>Account ending {c.mask.slice(-4)}</h2>
            <p>Support case {c.case_id}</p>
            <dl>
              <dt>Identity evidence reference</dt>
              <dd>{c.identity_file}</dd>
              <dt>Bank ownership evidence reference</dt>
              <dd>{c.beneficiary_file}</dd>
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
