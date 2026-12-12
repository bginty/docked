import { publicCustomersEnabled } from "./public-customer";

export function referralProgramEnabled(
  env: Record<string, string | undefined> = process.env,
) {
  return publicCustomersEnabled(env) && env.DOCKED_REFERRAL_REWARDS === "true";
}

export const friendPackVersion = "friend-standard-nine";
export const friendCodePattern = /^[A-Z0-9_]+-[0-9]{4}(?:-[0-9]+)?$/i;

export const referralPackSizes = [1, 3, 9] as const;
export const referralWheelSlots = [1, 3, 1, 3, 1, 9, 1, 3, 1] as const;
export const referralStandardOdds =
  "1 card · 5 in 9 / 3 cards · 3 in 9 / 9 cards · 1 in 9";

export type ReferralCampaign = {
  version: string;
  open: boolean;
  states: string[];
  opensAt: string;
  closesAt: string;
  limit: number;
  rulesPath: string;
};

export function referralPeriod(campaign: ReferralCampaign) {
  const format = new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Sydney",
    dateStyle: "medium",
    timeStyle: "short",
  });
  return `${format.format(new Date(campaign.opensAt))} to ${format.format(new Date(campaign.closesAt))} (Sydney time)`;
}

export function isStandardReferral(weights: number[]) {
  return (
    weights.length === 3 &&
    weights[0] === 5 &&
    weights[1] === 3 &&
    weights[2] === 1
  );
}

/** Draw indices match the server's nine Standard slots. Old Core tickets keep
 * their original proportional wheel until redeemed. */
export function referralWheel(weights: number[]) {
  if (isStandardReferral(weights)) {
    return referralWheelSlots.map((size, index) => ({
      size,
      from: (index * 100) / 9,
      to: ((index + 1) * 100) / 9,
    }));
  }
  let from = 0;
  return weights.flatMap((weight, i) => {
    const to = from + weight / 100;
    const segment = { size: referralPackSizes[i], from, to };
    from = to;
    return weight ? [segment] : [];
  });
}
export type ReferralPanel =
  | { enabled: false }
  | {
      enabled: true;
      code: string | null;
      campaignVersion: string | null;
      available: number;
      weights: number[];
      automatic?: boolean;
      pending?: number;
      next: { id: string; weights: number[]; sport?: "nfl" | "afl" | "nrl" } | null;
    };
