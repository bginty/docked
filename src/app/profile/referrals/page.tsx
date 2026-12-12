import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { AppShell } from "@/components/app-shell";
import { FriendInvite } from "@/components/friend-invite";
import { ReferralRewards } from "@/components/referral-rewards";
import { isPublicSport } from "@/core/public-customer";
import { packShopHref } from "@/core/pack-presentation";
import { activeSportCookie, workspaceSport } from "@/core/workspace-sport";
import { identity } from "@/server/auth";
import { friendDashboard } from "@/server/friend-dashboard";
import type { FriendDashboard } from "@/core/friend-dashboard";
import { referralProgramEnabled } from "@/core/referral-rewards";

export const dynamic = "force-dynamic";

export default async function FriendReferrals({
  searchParams,
}: {
  searchParams: Promise<{ sport?: string; packs?: string; previous?: string }>;
}) {
  const query = await searchParams;
  if (isPublicSport(query.packs)) redirect(packShopHref(query.packs, "mine"));
  const selected = workspaceSport(
    query.sport,
    (await cookies()).get(activeSportCookie)?.value,
  );
  const sport = isPublicSport(selected) ? selected : "afl";
  const who = await identity();
  if (!who)
    redirect(
      "/app/login?next=" +
        encodeURIComponent("/profile/referrals?sport=" + sport),
    );
  if (who.mfaRequired && who.aal !== "aal2")
    redirect("/mfa?next=/profile/referrals");
  if (query.previous === "1")
    return (
      <AppShell authenticated>
        <ReferralRewards sport={sport} earnedOnly />
      </AppShell>
    );
  const empty: FriendDashboard = {
    reason: "closed",
    code: null,
    sent: 0,
    pending: 0,
    earned: 0,
  };
  const dashboard = referralProgramEnabled()
    ? await friendDashboard(who).catch((): FriendDashboard => ({
        ...empty,
        reason: "unavailable",
      }))
    : empty;
  return (
    <AppShell authenticated>
      <FriendInvite dashboard={dashboard} sport={sport} />
    </AppShell>
  );
}
