import { AppShell } from "@/components/app-shell";
import { redirect } from "next/navigation";
import { z } from "zod";
import { AccessGate } from "@/components/community-basics";
import "./inbox.css";
import { NotificationCentre } from "@/components/notification-centre";
import { appViewer } from "@/server/app-view";
import { communityNotifications } from "@/server/community-social";
import { schedulePreviewNotifications } from "@/server/preview-maintenance";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Notifications",
  robots: { index: false, follow: false },
};
export default async function Notifications({ searchParams }: {
  searchParams: Promise<{ trade?: string | string[] }>;
}) {
  const room = z.uuid().safeParse((await searchParams).trade);
  if (room.success) redirect("/fantasy/market?offerRoom=" + room.data);
  const [{ who, configured }, data] = await Promise.all([
    appViewer(),
    communityNotifications(),
  ]);
  if (who && data.status === "ready") await schedulePreviewNotifications(who);
  return (
    <AppShell authenticated={!!who}>
      <h1 className="inbox-page-title">Notifications</h1>
      {!who ? (
        <AccessGate configured={configured} />
      ) : (
        <NotificationCentre data={data} />
      )}
    </AppShell>
  );
}
