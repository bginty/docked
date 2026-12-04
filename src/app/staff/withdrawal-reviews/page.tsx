import { redirect, notFound } from "next/navigation";
import { identity } from "@/server/auth";
import { withdrawalReviews, caseHistory } from "@/server/withdrawal-reviews";
import { AppShell } from "@/components/app-shell";
import { decideCase, updateHold, attachTransfer } from "./review-action";
import {
  bankSources,
  identitySources,
  holdLabels,
  matchLabels,
} from "@/core/withdrawal-document-checks";
import { z } from "zod";

export const dynamic = "force-dynamic";
const outcomeLabels: Record<string, string> = {
  verified: "Verified",
  identity_declined: "Identity declined",
  bank_declined: "Bank ownership declined",
};
function date(value: Date | string) {
  return new Date(value).toLocaleString("en-AU", {
    timeZone: "Australia/Sydney",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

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
  const history = await caseHistory(ticket);
  return (
    <AppShell authenticated>
      <section className="identity-page">
        <h1>Withdrawal reviews</h1>
        {result === "saved" && <p role="status">Review recorded.</p>}
        {result === "hold" && <p role="status">Evidence hold updated.</p>}
        {result === "linked" && <p role="status">Transfer reference linked.</p>}
        {result === "retry" && (
          <p role="alert">
            Could not confirm this decision. Check your assigned cases before
            trying again.
          </p>
        )}
        {cases.length === 0 && !ticket && (
          <p>
            {ticket
              ? "This case is no longer awaiting your review."
              : "You have no cases to review."}
          </p>
        )}
        {ticket && <a href="/staff/withdrawal-reviews">All assigned cases</a>}
        {!ticket && (
          <form method="get">
            <label>
              Find a case by reference
              <input name="case" required maxLength={36} />
            </label>
            <button className="button">Find case</button>
          </form>
        )}
        {ticket && !cases.length && !history.length && (
          <p>No matching case is available to your account.</p>
        )}
        {cases.map((c) => (
          <article key={c.case_id} id={c.case_id}>
            <h2>Account ending {c.mask.slice(-4)}</h2>
            <p>
              Support case <a href={"?case=" + c.case_id}>{c.case_id}</a>
            </p>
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
              {c.uploaded && (
                <fieldset>
                  <legend>Evidence checked</legend>
                  <label>
                    Photo ID reviewed
                    <select name="idKind" required defaultValue="">
                      <option value="" disabled>
                        Choose document type
                      </option>
                      {Object.entries(identitySources).map(([v, label]) => (
                        <option key={v} value={v}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Bank evidence reviewed
                    <select name="bankKind" required defaultValue="">
                      <option value="" disabled>
                        Choose document type
                      </option>
                      {Object.entries(bankSources).map(([v, label]) => (
                        <option key={v} value={v}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p>
                    Select each detail you confirmed from the documents.
                    Approval requires all five checks.
                  </p>
                  {Object.entries(matchLabels).map(([v, label]) => (
                    <label key={v}>
                      <input type="checkbox" name="matched" value={v} />
                      {label}
                    </label>
                  ))}
                  <label>
                    Working images after decision
                    <select name="disposition" required defaultValue="">
                      <option disabled value="">
                        Choose handling
                      </option>
                      <option value="normal">
                        Remove unless an existing hold applies
                      </option>
                      {Object.entries(holdLabels).map(([v, label]) => (
                        <option key={v} value={v}>
                          Preserve for {label.toLowerCase()}
                        </option>
                      ))}
                    </select>
                  </label>
                </fieldset>
              )}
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
        {history.length > 0 && (
          <section>
            <h2>{ticket ? "Case record" : "Held and recent cases"}</h2>
            {history.map((h) => {
              const active = Object.entries(holdLabels).filter(
                ([v]) => h.holds.find((entry) => entry.reason === v)?.active,
              );
              return (
                <article key={h.case_id}>
                  <p>
                    <a href={"?case=" + h.case_id}>{h.case_id}</a> ·{" "}
                    {h.outcome
                      ? outcomeLabels[h.outcome]
                      : h.abandoned
                        ? "Withdrawn"
                        : "Awaiting review"}
                  </p>
                  {ticket && (
                    <>
                      <p>
                        Submitted {date(h.opened_at)} Sydney time
                        {h.decided_at &&
                          " · Decision recorded " + date(h.decided_at)}
                      </p>
                      {h.checks && (
                        <>
                          <p>
                            {identitySources[h.checks.id]} ·{" "}
                            {bankSources[h.checks.bank]}
                          </p>
                          <ul>
                            {Object.entries(matchLabels).map(([v, label]) => (
                              <li key={v}>
                                {label} —{" "}
                                {h.checks!.matched.some((key) => key === v)
                                  ? "Confirmed"
                                  : "Unconfirmed"}
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                      <p>
                        {h.has_images
                          ? h.held
                            ? "Working images are on hold."
                            : "Working images are available for this case."
                          : "Working images have been removed."}
                      </p>
                      {h.held && (h.outcome || h.abandoned) && (
                        <p>
                          <a
                            href={
                              "/staff/withdrawal-reviews/" +
                              h.case_id +
                              "/identity"
                            }
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open held identity evidence
                          </a>
                          {" · "}
                          <a
                            href={
                              "/staff/withdrawal-reviews/" + h.case_id + "/bank"
                            }
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open held bank evidence
                          </a>
                        </p>
                      )}
                      {h.holds.length > 0 && (
                        <details>
                          <summary>Hold history</summary>
                          <ul>
                            {h.holds.map((e, i) => (
                              <li key={i}>
                                {date(e.at)} · {holdLabels[e.reason]}{" "}
                                {e.active ? "placed" : "released"}
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                      {h.has_images && (
                        <form action={updateHold}>
                          <input
                            type="hidden"
                            name="caseId"
                            value={h.case_id}
                          />
                          <label>
                            Manage evidence hold
                            <select name="reason" required defaultValue="">
                              <option value="" disabled>
                                Choose action
                              </option>
                              {Object.entries(holdLabels).map(([v, label]) => {
                                const held = active.some(([k]) => k === v);
                                return (
                                  <option
                                    value={held ? "release_" + v : v}
                                    key={v}
                                  >
                                    {held ? "Release" : "Place"}{" "}
                                    {label.toLowerCase()}
                                  </option>
                                );
                              })}
                            </select>
                          </label>
                          <label>
                            <input
                              required
                              name="confirm"
                              value="yes"
                              type="checkbox"
                            />{" "}
                            I confirm this change. Releasing the last hold
                            removes eligible images.
                          </label>
                          <button type="submit" className="button">
                            Update hold
                          </button>
                        </form>
                      )}
                      {h.transfers.map((t) => (
                        <p key={t.request}>
                          Withdrawal {t.request} · Westpac {t.transfer}
                        </p>
                      ))}
                      {h.outcome === "verified" && (
                        <details>
                          <summary>Link a completed Westpac transfer</summary>
                          <form action={attachTransfer}>
                            <p>
                              Record references from a transfer already made.
                              This entry records the link only.
                            </p>
                            <input
                              type="hidden"
                              name="caseId"
                              value={h.case_id}
                            />
                            <label>
                              Docked withdrawal reference
                              <input
                                name="request"
                                required
                                minLength={3}
                                maxLength={80}
                              />
                            </label>
                            <label>
                              Westpac transfer reference
                              <input
                                name="transfer"
                                required
                                minLength={3}
                                maxLength={80}
                              />
                            </label>
                            <button type="submit" className="button">
                              Link references
                            </button>
                          </form>
                        </details>
                      )}
                    </>
                  )}
                </article>
              );
            })}
          </section>
        )}
      </section>
    </AppShell>
  );
}
