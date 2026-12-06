import { OwnerViewSwitch, LogoutControls } from "./account-navigation";
import { StartupReady } from "./startup-loading";
import type { requireRole } from "@/server/auth";
import { db } from "@/server/db";
import { operationFilters } from "@/core/owner-operations";
import { ownerReportPeriod } from "@/core/owner-report-period";
import type { PublicOwnerSummary } from "@/core/public-owner-summary";

const aud = new Intl.NumberFormat("en-AU", {
  style: "currency",
  currency: "AUD",
});
export async function OwnerQuickDashboard({
  period,
  who,
}: {
  period?: string;
  who: Awaited<ReturnType<typeof requireRole>>;
}) {
  const today = period === "today";
  const selected = ownerReportPeriod({ period: period === "30" ? "30" : "7" });
  const filters = operationFilters({
    ...selected.query,
    ...(today && { start: selected.query.end }),
  });
  const days = await db()
    .begin(async (tx) => {
      await tx`select set_config('request.jwt.claim.sub',${who.user.id},true), set_config('request.jwt.claims',${JSON.stringify({ sub: who.user.id, session_id: who.sessionId, aal: who.aal })},true)`;
      const [row] =
        await tx`select private.owner_commercial_summary(${filters.startAt}::timestamptz,${filters.endAt}::timestamptz)->'days' days`;
      return row.days as PublicOwnerSummary["days"];
    })
    .catch(() => null);
  const totals = days?.length
    ? days.reduce(
        (sum, day) => ({
          customers: sum.customers + day.customers,
          sales: sum.sales + day.sales,
          refunds: sum.refunds + day.refunds,
        }),
        { customers: 0, sales: 0, refunds: 0 },
      )
    : null;
  const staffEnabled =
    process.env.DOCKED_HOSTED_PRODUCTION === "true" &&
    process.env.SITE_URL === "https://docked.com.au";
  return (
    <main className="owner-quick">
      <StartupReady />
      <header>
        <h1>Owner dashboard</h1>
      </header>
      <nav className="actions" aria-label="Reporting period">
        {[
          ["today", "Today"],
          ["7", "7 days"],
          ["30", "30 days"],
        ].map(([key, label]) => (
          <a
            className="admin-control"
            key={key}
            aria-current={
              key === (today ? "today" : selected.period) ? "page" : undefined
            }
            href={"/admin/operations?period=" + key}
          >
            {label}
          </a>
        ))}
      </nav>
      <p>
        {filters.start} – {filters.end} · Sydney
      </p>
      {totals ? (
        <dl className="owner-quick-metrics">
          <div>
            <dt>New registrations</dt>
            <dd>{totals.customers.toLocaleString("en-AU")}</dd>
          </div>
          <div>
            <dt>Gross credit purchases · AUD</dt>
            <dd>{aud.format(totals.sales / 100)}</dd>
          </div>
          <div>
            <dt>Net refunds · AUD</dt>
            <dd>{aud.format(totals.refunds / 100)}</dd>
          </div>
        </dl>
      ) : (
        <p role="status">
          Figures are temporarily unavailable. Reload to try again.
        </p>
      )}
      <nav className="actions" aria-label="Owner actions">
        <a className="pack-control primary" href="/admin/pack-awards">
          Issue award packs
        </a>
        {staffEnabled && (
          <a
            className="admin-control"
            href="https://staff.docked.com.au/admin/operations"
          >
            Full staff dashboard
          </a>
        )}
        <OwnerViewSwitch />
        <LogoutControls />
      </nav>
    </main>
  );
}
