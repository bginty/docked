create or replace function commercial_billing.reviewable_wallet_lots(member uuid)
returns table(id uuid,available bigint,origin text,provider text,sale_id uuid,created_at timestamptz)
language sql stable set search_path='' as $$
  select l.id,greatest(l.remaining-l.withdrawal_reserved,0),
    case when l.source ~ '^closed-loop-v1:[0-9a-f-]{36}:[0-9]+$' then 'Card sale' when l.source=l.receipt then 'Store top-up' else 'Other wallet credit' end,
    r.provider,case when l.source ~ '^closed-loop-v1:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}:[0-9]+$' then split_part(l.source,':',2)::uuid end,l.created_at
  from commercial_billing.lots l join commercial_billing.receipts r on r.key=l.receipt
  where l.member_id=member and l.remaining>l.withdrawal_reserved and r.environment='commercial'
    and r.credited and r.state='PURCHASED' and r.refunded_cents=0 and (r.provider<>'apple' or r.apple_net_refund_cents=0)
    and not exists(select from commercial_billing.recovery_cases h where h.state='OPEN' and (h.member_id=member or h.receipt=l.receipt))
$$;
