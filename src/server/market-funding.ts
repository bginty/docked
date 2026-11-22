import type { Sql } from "postgres";
import type { BillingEnvironment } from "../core/commercial-billing";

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
  return sql`p.price>0 and p.opened_at is not null and jsonb_array_length(p.funding)>0
    and not exists (select 1 from jsonb_array_elements(p.funding) f where not exists (
      select 1 from commercial_billing.lots l where l.id::text=f->>'lot'
        and l.receipt=f->>'receipt' and l.member_id=p.member_id and ${eligibleMarketLot(sql, environment)}))`;
}
