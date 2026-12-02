import { referralProgramEnabled } from "@/core/referral-rewards";
import { ReferralPanelView } from "./referral-panel-view";
import type { PublicSport } from "@/core/public-customer";

export function ReferralRewards({ sport }: { sport: PublicSport }) {
  return referralProgramEnabled() ? <ReferralPanelView sport={sport} /> : null;
}
