import { referralProgramEnabled } from "@/core/referral-rewards";
import { ReferralPanelView } from "./referral-panel-view";
import type { PublicSport } from "@/core/public-customer";

export function ReferralRewards({ sport, earnedOnly = false }: { sport: PublicSport; earnedOnly?: boolean }) {
  return referralProgramEnabled() ? <ReferralPanelView sport={sport} earnedOnly={earnedOnly} /> : null;
}
