import { AppShell } from "@/components/app-shell";
import { redirect } from "next/navigation";
import { z } from "zod";
import { tradeAlertLink } from "@/core/trade-alert-link";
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
  searchParams: Promise<{ trade?: string | string[]; focus?: string | string[] }>;
}) {
  const params = await searchParams;
  const room = z.uuid().safeParse(params.trade);
  const focus = z.uuid().safeParse(params.focus);
  if (room.success) redirect(tradeAlertLink(room.data, focus.data)!);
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
