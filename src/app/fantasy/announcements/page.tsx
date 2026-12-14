import { productName } from "../../../brand/customer-brand";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { OfficialAnnouncement } from "@/components/official-announcement";
import { memberAnnouncements } from "@/server/member-announcements";
import { FantasyLoadError } from "@/components/fantasy-load-error";
export const dynamic = "force-dynamic";
export const metadata = {
  title: `${productName} announcements`,
  robots: { index: false, follow: false },
};
export default async function Announcements({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const q = await searchParams,
    page = Math.max(1, Math.min(1000, Number(q.page) || 1));
  let items;
  try {
    items = await memberAnnouncements(page);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return (
      <FantasyLoadError
        authRequired={message === "Authentication required"}
        mfaRequired={message === "Privileged MFA required"}
      />
    );
  }
  return (
    <AppShell authenticated>
      <h1>{productName} announcements</h1>
      <Link className="button ghost" href="/fantasy/social">
        Back to Social
      </Link>
      {items.length ? (
        items
          .slice(0, 25)
          .map((item) => (
            <OfficialAnnouncement key={item.id} item={item} archive />
          ))
      ) : (
        <p>No published announcements yet.</p>
      )}
      <nav className="actions" aria-label="Announcement pages">
        {page > 1 && <Link href={`?page=${page - 1}`}>Previous</Link>}
        {items.length > 25 && <Link href={`?page=${page + 1}`}>Next</Link>}
      </nav>
    </AppShell>
  );
}
