import type { MemberTestView } from "./member-test-wallet";
/** Shared presentation contract, independent of the settlement implementation. */
export type PackShopState = Pick<
  MemberTestView,
  "member" | "economyEnabled"
> & {
  packs: (Omit<MemberTestView["packs"][number], "type"> & {
    type: MemberTestView["packs"][number]["type"] | "CORE";
    referralReward?: boolean;
    award?: { id: string; reason: "PROMOTION" | "PRIZE" } | null;
  })[];
  products: (Omit<
    MemberTestView["products"][number],
    "inventoryScope" | "availabilityReason"
  > & { availabilityReason: string | null })[];
  wallet: { spendable: number; reviewRequired?: boolean };
  environment?: "commercial";
};
