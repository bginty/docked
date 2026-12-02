import "server-only";
import { z } from "zod";
import { currentConsentVersions } from "@/core/auth-readiness";
import { memberCommercial } from "./member-commercial";

export const referralCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("panel"), sport: z.enum(["nfl", "afl", "nrl"]).optional() }).strict(),
  z.object({ action: z.literal("reveal"), spin: z.string().uuid() }).strict(),
  z
    .object({
      action: z.literal("spin"),
      spin: z.string().uuid(),
      sport: z.enum(["nfl", "afl", "nrl"]),
    })
    .strict(),
]);

export async function memberReferral(command: z.infer<typeof referralCommand>) {
  const member = await memberCommercial("mutation");
  const versions = currentConsentVersions();
  return member.rewardSession(async (tx, actor, ledger) => {
    if (command.action === "reveal") {
      const [row] = await tx`select commercial_billing.reveal_round_one_pack(${command.spin}::uuid) result`;
      if (!row.result) throw Error("Award unavailable");
      return row.result;
    }
    if (command.action === "spin")
      return ledger.redeemReferral(
        tx,
        actor,
        command.spin,
        command.sport,
        versions,
      );
    if (command.sport) {
      const [row] = await tx`select commercial_billing.round_one_panel(${versions.terms},${versions.privacy},${command.sport}) result`;
      return row.result;
    }
    const [row] =
      await tx`select commercial_billing.referral_panel(${versions.terms},${versions.privacy}) result`;
    return row.result;
  });
}

export async function confirmSignupReferral() {
  const member = await memberCommercial("mutation");
  const versions = currentConsentVersions();
  await member.rewardSession(async (tx) => {
    await tx`select commercial_billing.confirm_referral(${versions.terms},${versions.privacy})`;
  });
}
