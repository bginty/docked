import "server-only";
import {
  referralProgramEnabled,
  type ReferralCampaign,
} from "@/core/referral-rewards";
import { db } from "./db";

export async function publicReferralCampaign(): Promise<ReferralCampaign | null> {
  if (!referralProgramEnabled()) return null;
  try {
    const [row] =
      await db()`select private.referral_campaign_status() as campaign`;
    return row?.campaign ?? null;
  } catch {
    // Optional referrals must never interrupt ordinary account registration.
    return null;
  }
}
