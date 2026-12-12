import "server-only";
import {
  referralProgramEnabled,
  type ReferralCampaign,
} from "@/core/referral-rewards";
import { db } from "./db";

export async function friendPacksOpen() {
  if (!referralProgramEnabled()) return false;
  try {
    const [row] = await db()`select private.friend_packs_open() as enabled`;
    return row?.enabled === true;
  } catch {
    return false;
  }
}

export async function roundOneOpening(): Promise<string | null> {
  try {
    const [row] = await db()`select private.round_one_rules_opening() starts`;
    return row?.starts ? new Date(row.starts).toISOString() : null;
  } catch {
    return null;
  }
}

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
