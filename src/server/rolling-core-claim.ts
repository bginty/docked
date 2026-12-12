import type { Sql } from "postgres";
import {
  assertCommercialApproval,
  type BillingEnvironment,
} from "../core/commercial-billing";

export async function rollingCoreStatus(tx: Sql, member: string, sport?: string) {
  const status = sport === undefined
    ? tx`commercial_billing.rolling_core_status(${member}::uuid)`
    : tx`commercial_billing.rolling_core_status(${member}::uuid,${sport}::text)`;
  const [control] = await tx<
    {
      status: {
        member: string;
        enabled: boolean;
        canClaim: boolean;
        nextAt: string | null;
        serverTime: string;
        packId: string | null;
        sport: string | null;
        opened: boolean;
      };
      starter_available: boolean;
      environment: BillingEnvironment;
      policy_version: string;
      approvals: Record<string, unknown>;
    }[]
  >`select ${status} status, commercial_billing.core_starter_available(${member}::uuid) starter_available,
      environment,policy_version,approvals from commercial_billing.control where id`;
  if (!control) throw Error("Daily pack status unavailable");
  let issuancePaused = false;
  try {
    // rewardSession has already matched the control to the runtime environment.
    assertCommercialApproval(control, control.environment, "dailyCoreValidUntil");
  } catch {
    issuancePaused = true;
  }
  return {
    ...control.status,
    starterAvailable: control.starter_available,
    canClaim: control.status.canClaim && !issuancePaused,
    issuancePaused,
  };
}

export async function claimRollingCore(
  tx: Sql,
  member: string,
  sport: string,
  previous: string | null,
  perSport = false,
) {
  const [issued] = perSport
    ? await tx`select commercial_billing.claim_sport_rolling_core(${member}::uuid,${sport},${previous}::uuid) as id`
    : await tx`select commercial_billing.claim_rolling_core(${member}::uuid,${sport},${previous}::uuid) as id`;
  const [receipt] =
    await tx`select p.id,p.product->>'sport' sport,p.opened_at is not null as opened
    from commercial_billing.packs p where p.id=${issued.id} and p.member_id=${member}
      and p.core_reward_id=p.id and p.product->>'origin'='daily'`;
  if (!receipt) throw Error("Daily claim receipt unavailable");
  return {
    ...(await rollingCoreStatus(tx, member, perSport ? sport : undefined)),
    claimedPack: {
      id: receipt.id,
      sport: receipt.sport,
      opened: receipt.opened,
    },
  };
}
