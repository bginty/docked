import { productName, productUpper } from "@/brand/customer-brand";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/server/auth";
import { adminSearch } from "@/server/admin-search";
import { adminRecord } from "@/server/admin-record";
import type { AdminRecord } from "@/core/admin-record";
import { AdminRecordDetail } from "@/components/admin-record-detail";
import { BetaCreditRequestPanel } from "@/components/beta-credit-request-panel";
import { FounderCreditPanel } from "@/components/founder-credit-panel";
import {
  adminRoles,
  adminNavigation,
  canAccessAdminSection,
  type AdminSearchResponse,
  type AdminSection,
} from "@/core/admin-navigation";
import { adminWorkspaces } from "@/core/admin-workspaces";
import { AdminAnnouncementDraft } from "@/components/admin-announcement-draft";
import { AdminShell } from "@/components/admin-shell";
import { adminDisplayName } from "@/server/admin-display-name";
import { adminUnreadNotifications } from "@/server/admin-unread-notifications";
import { AppAuthShell } from "@/components/app-auth-shell";
import { publicOwnerSections } from "@/core/public-owner-support";
import { PublicOwnerSupport } from "@/components/public-owner-support";
export const dynamic = "force-dynamic";
export const metadata = {
  title: `${productName} administrative workspace`,
  robots: { index: false, follow: false },
};
export default async function AdminWorkspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { section } = await params;
  const item = adminNavigation.find((item) => item.id === section);
  if (!item || section === "dashboard") notFound();
  let who;
  try {
    who = await requireRole([...adminRoles]);
  } catch {
    return (
      <AppAuthShell>
        <h1>Verified staff access required</h1>
        <p>Assigned permissions and MFA are required.</p>
        <Link href="/app/login">Sign in</Link>
      </AppAuthShell>
    );
  }
  if (!canAccessAdminSection(who.role, section))
    return (
      <AppAuthShell>
        <h1>Additional permission required</h1>
        <p>This workspace is not available to your assigned role.</p>
        <Link href="/admin">Back to staff portal</Link>
      </AppAuthShell>
    );
  const workspace =
    adminWorkspaces[section as Exclude<AdminSection, "dashboard">];
  const query = await searchParams;
  const publicMode = process.env.DOCKED_BETA_STAGING !== "true";
  if (publicMode && !publicOwnerSections.has(section))
    return (
      <AdminShell role={who.role} displayName={await adminDisplayName(who)}>
        <h1>{item.label}</h1>
        <p>
          This optional workspace is unavailable for commercial launch. No beta
          assets or activation controls are exposed.
        </p>
        <Link href="/admin/operations">Commercial operations</Link>
      </AdminShell>
    );
  const selectedRecord = typeof query.record === "string" ? query.record : "";
  const q = typeof query.q === "string" ? query.q : "";
  const page = typeof query.page === "string" ? query.page : "1";
  let search: AdminSearchResponse | null = null;
  let record: AdminRecord | null = null;
  let recordProblem = "";
  let problem = "";
  if (workspace.category && selectedRecord) {
    try {
      record = await adminRecord({
        record: selectedRecord,
        category: workspace.category,
        historyPage:
          typeof query.historyPage === "string" ? query.historyPage : "1",
      });
      if (!record)
        recordProblem = "Record not found. Search for another record below.";
    } catch {
      recordProblem =
        "Record details are unavailable. Check your permissions and try again.";
    }
  }
  if (workspace.category && q.trim().length >= 2) {
    try {
      search = await adminSearch({ q, page, category: workspace.category });
    } catch {
      problem =
        "Records are unavailable. Check your permissions and try again.";
    }
  }
  const [displayName, unreadCount] = await Promise.all([
    adminDisplayName(who),
    adminUnreadNotifications(),
  ]);
  return (
    <AdminShell
      role={who.role}
      displayName={displayName}
      unreadCount={unreadCount}
      active={item.id}
    >
      {!publicMode &&
        ["competitions", "users", "rewards"].includes(section) &&
        ["owner", "admin"].includes(who.role) && (
          <Link className="button" href="/admin/member-release">
            Prize schedules & team names
          </Link>
        )}
      <section className="admin-workspace owner-command-page">
        <p className="eyebrow">{productUpper} OPERATIONS · {who.role}</p>
        <h1>{item.label}</h1>
        <p>{workspace.description}</p>
        {publicMode && section === "users" && who.role === "owner" && (
          <Link className="admin-control" href="/admin/members">View all users</Link>
        )}
        <nav className="actions" aria-label={`${item.label} tools`}>
          {(publicMode
            ? [
                { label: "Commercial operations", href: "/admin/operations" },
                {
                  label: "Billing and refunds",
                  href: "/admin/commercial-billing",
                  roles: ["owner"] as const,
                },
                {
                  label: "Operational incidents",
                  href: "/admin/incidents",
                  roles: ["owner"] as const,
                },
              ]
            : workspace.actions
          )
            .filter(
              (action) =>
                !action.roles ||
                action.roles.includes(who.role as (typeof adminRoles)[number]),
            )
            .map((action) => (
              <Link
                key={action.href}
                className="button ghost"
                href={action.href}
              >
                {action.label}
              </Link>
            ))}
        </nav>
        {publicMode && section === "cards" && who.role === "owner" && (
          <Link className="button ghost" href="/admin/rosters">
            Player roster and club export
          </Link>
        )}
        {recordProblem && <p role="alert">{recordProblem}</p>}
        {record && <AdminRecordDetail record={record} />}
        {publicMode &&
          section === "users" &&
          record &&
          who.role === "owner" && (
            <>
              <Link
                className="button ghost"
                href={`/admin/pack-awards?member=${encodeURIComponent(record.id)}`}
              >
                Award packs to this customer
              </Link>
              <PublicOwnerSupport
                target={record.id}
                disabledAt={
                  typeof record.fields["Restricted at"] === "string"
                    ? record.fields["Restricted at"]
                    : null
                }
              />
            </>
          )}
        {!publicMode && section === "rewards" && who.role === "owner" && (
          <>
            <FounderCreditPanel />
            <BetaCreditRequestPanel />
          </>
        )}
        {workspace.category && (
          <section className="admin-workspace-panel">
            <h2>Find records</h2>
            <form className="admin-workspace-search" method="get">
              <label>
                Search by name or record ID
                <input
                  name="q"
                  minLength={2}
                  maxLength={120}
                  defaultValue={q}
                  required
                />
              </label>
              <button className="button" type="submit">
                Search
              </button>
            </form>
            {problem && <p role="alert">{problem}</p>}
            {search && (
              <>
                <p>
                  {search.results.length
                    ? `Page ${search.page}`
                    : "No matching records."}
                </p>
                <ul className="admin-records">
                  {search.results.map((record) => (
                    <li key={`${record.category}:${record.id}`}>
                      <Link href={record.href}>
                        <strong>{record.title}</strong>
                      </Link>
                      <span>{record.detail}</span>
                      <small>Record: {record.id}</small>
                    </li>
                  ))}
                </ul>
                <nav className="actions" aria-label="Record pages">
                  {search.page > 1 && (
                    <Link
                      className="button ghost"
                      href={`?q=${encodeURIComponent(q)}&page=${search.page - 1}`}
                    >
                      Previous
                    </Link>
                  )}
                  {search.hasMore && (
                    <Link
                      className="button ghost"
                      href={`?q=${encodeURIComponent(q)}&page=${search.page + 1}`}
                    >
                      Next
                    </Link>
                  )}
                </nav>
              </>
            )}
          </section>
        )}
        {section === "communications" && <AdminAnnouncementDraft />}
        <section className="admin-workspace-panel">
          <h2>Access & activation</h2>
          {workspace.restrictions.map((restriction) => (
            <p key={restriction}>{restriction}</p>
          ))}
        </section>
        <Link
          className="button ghost"
          href={who.role === "owner" ? "/admin/operations" : "/admin"}
        >
          Back to dashboard
        </Link>
      </section>
    </AdminShell>
  );
}
