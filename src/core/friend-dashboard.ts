import { supportMailto } from "../brand/customer-brand";
export const referralHelp = {
  staff: [
    "Staff accounts are excluded from this promotion.",
    "View eligibility",
    "/rewards",
  ],
  phone: [
    "Verify your Australian mobile to get your code.",
    "Verify mobile",
    "/app/verify-phone",
  ],
  email: [
    "Verify your email address to get your code.",
    "Email verification help",
    "/app/check-email?type=verification",
  ],
  username: [
    "Choose a username to create your referral code.",
    "Set username",
    "/profile?tab=about#edit",
  ],
  consent: [
    "Review the current account terms to get your code.",
    "Review terms",
    "/app/onboarding/public",
  ],
  region: [
    "Referrals are available in NSW, Victoria, Queensland and Tasmania.",
    "Check eligibility",
    "/rewards",
  ],
  restricted: [
    "This account is currently ineligible for referral rewards.",
    "Contact support",
    supportMailto,
  ],
  closed: [
    "The referral promotion is currently closed.",
    "View reward details",
    "/rewards",
  ],
  unavailable: [
    "We couldn’t load your referral details.",
    "Try again",
    "/profile/referrals",
  ],
} as const;
export type FriendDashboard = {
  customerOnly?: boolean;
  reason: keyof typeof referralHelp | "eligible";
  code: string | null;
  sent: number;
  pending: number;
  earned: number;
  recent?: { at: string; sport: "afl" | "nrl" | "nfl" }[];
};
