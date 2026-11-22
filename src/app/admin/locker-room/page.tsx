import { notFound } from "next/navigation";
import { requireRole } from "@/server/auth";
import { db } from "@/server/db";
import { setCommunityClaims } from "@/server/community-social";
import { LockerRoomModeration } from "@/components/locker-room-moderation";
export const dynamic = "force-dynamic";
export default async function Page() {
  if (process.env.DOCKED_LOCKER_ROOM !== "true") notFound();
  const actor = await requireRole(["owner"]);
  const data = await db().begin(async (tx) => {
    await setCommunityClaims(tx, actor);
    return (await tx`select private.lounge_review() result`)[0].result;
  });
  return <LockerRoomModeration reports={data.reports} history={data.history} />;
}
