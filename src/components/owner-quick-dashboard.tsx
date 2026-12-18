import { OwnerViewSwitch, LogoutControls } from "./account-navigation";
import { StartupReady } from "./startup-loading";
import { OwnerGridironScores } from "./owner-gridiron-scores";
import { OwnerAnnouncementComposer } from "./owner-announcement-composer";
import { loadFounder, updateFounder } from "@/server/founder";
import { FounderDesk } from "./founder-desk";
import { AdminIcon } from "./admin-icon";
import type { requireRole } from "@/server/auth";
import { db } from "@/server/db";
import { operationFilters } from "@/core/owner-operations";
import { ownerReportPeriod } from "@/core/owner-report-period";
import type { PublicOwnerSummary } from "@/core/public-owner-summary";
import {
  appOpenTrackingStart,
  countNativeOpens,
} from "@/server/native-app-opens";

const aud = new Intl.NumberFormat("en-AU", {
  style: "currency",
  currency: "AUD",
});
const reportingDate = new Intl.DateTimeFormat("en-AU", {
  timeZone: "Australia/Sydney",
  day: "numeric",
  month: "short",
  year: "numeric",
});
export async function OwnerQuickDashboard({
  period,
  who,
}: {
  period?: string;
  who: Awaited<ReturnType<typeof requireRole>>;
}) {
  const initialQuery = { period: period === "today" || period === "7" ? period : "30" };
  const report = await loadFounder(who, initialQuery).catch(() => null);
  const today = period === "today";
  const selected = ownerReportPeriod({ period: period === "30" ? "30" : "7" });
  const filters = operationFilters({
    ...selected.query,
    ...(today && { start: selected.query.end }),
  });
  const trackingStart = appOpenTrackingStart();
  const [days, opens] = report ? [null,null] : await Promise.all([
    db()
      .begin(async (tx) => {
        await tx`select set_config('request.jwt.claim.sub',${who.user.id},true), set_config('request.jwt.claims',${JSON.stringify({ sub: who.user.id, session_id: who.sessionId, aal: who.aal })},true)`;
        const [row] =
          await tx`select private.owner_commercial_summary(${filters.startAt}::timestamptz,${filters.endAt}::timestamptz)->'days' days`;
        return row.days as PublicOwnerSummary["days"];
      })
      .catch(() => null),
    trackingStart
      ? countNativeOpens(filters.start, filters.end).catch(() => null)
      : null,
  ]);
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
  const metrics = [
    {
      label: "Total spent",
      value: totals && aud.format(totals.sales / 100),
      icon: "credits",
      note: "AUD credit purchases",
    },
    {
      label: "App opens",
      value: opens?.toLocaleString("en-AU"),
      icon: "chart",
      note: trackingStart ? "iOS & Android" : "Tracking is off",
    },
    {
      label: "New registrations",
      value: totals?.customers.toLocaleString("en-AU"),
      icon: "users",
    },
    {
      label: "Net refunds",
      value: totals && aud.format(totals.refunds / 100),
      icon: "wallet",
      note: "AUD",
    },
  ];
  return (
    <main className="owner-quick">
      <StartupReady />
      <header className="owner-quick-hero">
        <img src="/brand/docked/admin/three-sport-banner.webp" alt="" />
        <div>
          <p>Owner dashboard</p>
          <h1>Commercial operations</h1>
        </div>
      </header>
      {report ? <FounderDesk initial={report} initialQuery={initialQuery} update={updateFounder} /> : <>
      <p role="status">Insights unavailable. Showing legacy figures including internal purchases.</p>
      <div className="owner-quick-period">
        <nav aria-label="Reporting period">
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
        <span>
          {reportingDate.formatRange(
            new Date(filters.start),
            new Date(filters.end),
          )}{" "}
          · Sydney
        </span>
      </div>
      <dl
        className="owner-quick-metrics"
        aria-label="Commercial figures for the selected period"
      >
        {metrics.map(({ label, value, icon, note }) => (
          <div key={label} className={"owner-quick-metric metric-" + icon}>
            <dt>
              <AdminIcon name={icon} />
              {label}
            </dt>
            <dd className={value == null ? "is-unavailable" : undefined}>
              {value ?? "Unavailable"}
            </dd>
            {note && <dd className="metric-note">{note}</dd>}
          </div>
        ))}
      </dl>
      {!totals && (
        <p role="status">
          Registration and purchase figures are temporarily unavailable. Reload
          to try again.
        </p>
      )}
      </>}
      <section id="owner-actions" className="owner-quick-tools" aria-label="Owner actions">
        {process.env.DOCKED_LOCKER_ROOM === "true" && (
          <OwnerAnnouncementComposer />
        )}
        <div className="owner-quick-shortcuts">
          <a className="pack-control primary" href="/admin/pack-awards">
            Issue award packs
          </a>
          <OwnerViewSwitch />
        </div>
      </section>
      {!report && <details className="owner-quick-definitions">
        <summary>About these figures</summary>
        <p>
          Total spent counts customer credit purchases in AUD before refunds.
        </p>
        {trackingStart && (
          <p>
            App opens count opted-in iPhone and Android members opening the app
            or returning after 30 seconds away. Tracking began{" "}
            {reportingDate.format(trackingStart)}.
          </p>
        )}
      </details>}
      {process.env.DOCKED_GRIDIRON_MANUAL_REFRESH === "true" && (
        <details className="owner-quick-scores">
          <summary>
            <AdminIcon name="trophy" />
            American Football postgame scores
            <AdminIcon name="arrow" />
          </summary>
          <OwnerGridironScores owner={who.user.id} />
        </details>
      )}
      <footer className="owner-quick-footer">
        <LogoutControls />
        {staffEnabled && (
          <a
            className="pack-control primary"
            href="https://staff.docked.com.au/admin/operations"
          >
            Switch to staff dashboard <AdminIcon name="arrow" />
          </a>
        )}
      </footer>
    </main>
  );
}
