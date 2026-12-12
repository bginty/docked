import "server-only";
import { currentConsentVersions } from "@/core/auth-readiness";
import { setCommunityClaims } from "./community-social";
import { db } from "./db";
import type { identity } from "./auth";
import type { FriendDashboard } from "@/core/friend-dashboard";

type Actor = NonNullable<Awaited<ReturnType<typeof identity>>>;
export async function friendDashboard(who: Actor): Promise<FriendDashboard> {
  const versions = currentConsentVersions();
  return db().begin(async (tx) => {
    await setCommunityClaims(tx, who);
    await tx`select set_config('docked.reward_terms',${versions.terms},true),set_config('docked.reward_privacy',${versions.privacy},true)`;
    const [row] = await tx`select private.friend_dashboard() dashboard`;
    return row.dashboard as FriendDashboard;
  });
}
export async function friendReceipt(who: Actor, ticket: string) {
  return db().begin(async (tx) => {
    await setCommunityClaims(tx, who);
    const [row] =
      await tx`select private.friend_mail_receipt(${ticket}::uuid) status`;
    return row.status as {
      status: string;
      sent: number;
      pending: number;
    } | null;
  });
}
