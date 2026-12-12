import Link from "next/link";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { AppShell } from "@/components/app-shell";
import { FriendInvite } from "@/components/friend-invite";
import { ReferralRewards } from "@/components/referral-rewards";
import { isPublicSport } from "@/core/public-customer";
import { sportDisplayName } from "@/core/customer-sports";
import { packShopHref } from "@/core/pack-presentation";
import { activeSportCookie, workspaceSport } from "@/core/workspace-sport";
import { identity } from "@/server/auth";
import { memberCommercial } from "@/server/member-commercial";
import { friendPacksOpen } from "@/server/public-referral-status";

export const dynamic = "force-dynamic";

export default async function FriendReferrals({ searchParams }: {
  searchParams: Promise<{ sport?: string; packs?: string; previous?: string }>;
}) {
  const query = await searchParams;
  if (isPublicSport(query.packs)) redirect(packShopHref(query.packs, "mine"));
  const selected = workspaceSport(query.sport, (await cookies()).get(activeSportCookie)?.value);
  const sport = isPublicSport(selected) ? selected : "afl";
  const who = await identity();
  if (!who) redirect("/app/login?next=" + encodeURIComponent("/profile/referrals?sport=" + sport));
  if (who.mfaRequired && who.aal !== "aal2") redirect("/mfa?next=/profile/referrals");
  if (query.previous === "1") return <AppShell authenticated><ReferralRewards sport={sport} earnedOnly /></AppShell>;
  const open = await friendPacksOpen();
  let code: string | null = null;
  let unavailable = false;
  if (open) {
    try {
      const member = await memberCommercial("mutation");
      code = await member.rewardSession(async tx => (await tx`select commercial_billing.my_friend_invite() code`)[0]?.code ?? null);
    } catch { unavailable = true; }
  }
  return <AppShell authenticated><section className="fantasy-panel">
    <h1>Refer a friend</h1>
    {open ? <>
      <p>Give a friend a Standard 9-card pack and get one yourself when they sign up with your code and verify their email and Australian mobile.</p>
      <p>Your link starts with {sportDisplayName(sport)}. Your friend can choose the sport for both packs at signup.</p>
      {code ? <FriendInvite code={code} sport={sport} /> :
        <p role="status">{unavailable ? "Your code couldn’t be loaded. Check your account verification and try again." : "A code is available to eligible members with a verified account and a username."}</p>}
    </> : <p>Friend referrals are currently closed.</p>}
    <Link href="/rewards">Referral details</Link> · <Link href="/profile/referrals?previous=1">Earlier rewards</Link>
  </section></AppShell>;
}
