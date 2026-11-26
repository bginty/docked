import type { Sql } from "postgres";

export async function claimRollingCore(
  tx: Sql,
  member: string,
  sport: string,
  previous: string | null,
) {
  const [issued] =
    await tx`select commercial_billing.claim_rolling_core(${member}::uuid,${sport},${previous}::uuid) as id`;
  const [receipt] =
    await tx`select p.id,p.product->>'sport' sport,p.opened_at is not null as opened,
    commercial_billing.rolling_core_status(${member}::uuid) as status
    from commercial_billing.packs p where p.id=${issued.id} and p.member_id=${member}
      and p.core_reward_id=p.id and p.product->>'origin'='daily'`;
  if (!receipt) throw Error("Daily claim receipt unavailable");
  return {
    ...receipt.status,
    claimedPack: {
      id: receipt.id,
      sport: receipt.sport,
      opened: receipt.opened,
    },
  };
}
