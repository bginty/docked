import type { Sql } from "postgres";
import type { BillingEnvironment } from "../core/commercial-billing";

// Some isolated billing fixtures predate wallet withdrawal reservations.
export function unreservedCredits(sql: Sql) {
  return sql`greatest(l.remaining - coalesce((to_jsonb(l)->>\'withdrawal_reserved\')::bigint, 0), 0)`;
}

// The wallet lot keeps the original provider receipt through every resale.
export function eligibleMarketLot(sql: Sql, environment: BillingEnvironment) {
  return sql`(l.source = l.receipt or l.source ~ '^closed-loop-v1:[a-f0-9-]{36}:[0-9]+$')
    and exists (select 1 from commercial_billing.receipts r
      where r.key=l.receipt and r.environment=${environment} and r.state='PURCHASED'
      and r.credited and r.money_recorded and r.gross_cents>0 and r.refunded_cents=0
      and not exists (select 1 from commercial_billing.recovery_cases h
                      where h.receipt=r.key and h.state='OPEN'))`;
}
export function eligibleMarketPack(sql: Sql, environment: BillingEnvironment) {
  // Promotional origins have an immutable issuance record. The member
  // must open the pack before its cards enter the existing market checks.
  // Older ledgers can predate these promotional pack origins.
  return sql`p.opened_at is not null and ((p.price=0 and (to_jsonb(p)->>'award_id' is not null or to_jsonb(p)->>'core_reward_id' is not null or to_jsonb(p)->>'referral_spin_id' is not null or to_jsonb(p)->>'friend_claim' is not null)) or (
    p.price>0 and jsonb_array_length(p.funding)>0
    and not exists (select 1 from jsonb_array_elements(p.funding) f where not exists (
      select 1 from commercial_billing.lots l where l.id::text=f->>'lot'
        and l.receipt=f->>'receipt' and l.member_id=p.member_id and ${eligibleMarketLot(sql, environment)}))))`;
}

export function spendableCreditLot(
  sql: Sql,
  environment: BillingEnvironment,
  marketOnly: boolean,
) {
  const marketLot = eligibleMarketLot(sql, environment);
  if (marketOnly) return marketLot;
  return sql`((l.source not like 'closed-loop-v1:%' and not exists (
    select 1 from commercial_billing.receipts ar where ar.key=l.receipt and ar.provider='apple'
      and (ar.state<>'PURCHASED' or ar.apple_net_refund_cents<>0)
  )) or ${marketLot})`;
}
