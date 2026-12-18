import { productName } from "@/brand/customer-brand";
import Link from "next/link";
import { searchDestination } from "@/core/admin-navigation";
import { ownerMemberDirectory } from "@/server/owner-member-directory";

export const dynamic = "force-dynamic";
export const metadata = {
  title: `All users · ${productName}`,
  robots: { index: false, follow: false },
};

export default async function OwnerMembers({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const directory = await ownerMemberDirectory(params).catch(() => null);
  const last = directory?.members.at(-1);
  return (
    <main className="admin-workspace owner-command-page">
      <Link href="/admin/operations">Commercial operations</Link>
      <h1>All users</h1>
      {directory ? (
        <section className="admin-workspace-panel">
          <form className="admin-workspace-search" method="get">
            <label>
              Filter by name, username or account ID
              <input name="q" maxLength={120} defaultValue={directory.q} />
            </label>
            <button className="admin-control" type="submit">
              Filter
            </button>
            {directory.q && <Link href="/admin/members">Clear filter</Link>}
          </form>
          {directory.members.length === 0 && <p>No users found.</p>}
          <ul className="admin-records">
            {directory.members.map((user) => (
              <li key={user.member_id}>
                <strong>
                  {user.has_profile ? (
                    <Link href={searchDestination("members", user.member_id)}>
                      {user.display_name || user.handle || "Member"}
                    </Link>
                  ) : (
                    "New signup"
                  )}
                </strong>
                {user.handle && <span>@{user.handle}</span>}
                <span>
                  {user.account_status} · Joined{" "}
                  {new Date(user.joined).toLocaleDateString("en-AU", {
                    timeZone: "Australia/Sydney",
                  })}
                </span>
                {!user.handle && <small>Account {user.member_id}</small>}
              </li>
            ))}
          </ul>
          <nav className="actions" aria-label="User directory pages">
            {params.before && (
              <Link
                href={
                  "/admin/members?" + new URLSearchParams({ q: directory.q })
                }
              >
                Newest users
              </Link>
            )}
            {directory.more && last && (
              <Link
                href={
                  "/admin/members?" +
                  new URLSearchParams({
                    q: directory.q,
                    before: last.joined,
                    id: last.member_id,
                  })
                }
              >
                Older users
              </Link>
            )}
          </nav>
        </section>
      ) : (
        <p role="alert">
          The user directory is unavailable. Check your Owner sign-in and MFA,
          then try again.{" "}
          <Link href="/app/login?next=%2Fadmin%2Fmembers">Sign in</Link>
        </p>
      )}
    </main>
  );
}
