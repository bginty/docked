-- Both rows start disabled. This migration does not grant credits or change approval.
set local lock_timeout = '2s';
set local statement_timeout = '10s';
alter table commercial_billing.receipts
  add constraint receipts_store_binding_six check (
    (provider='google' and account_binding ~ '^[0-9a-f]{64}$' and apple_net_refund_cents is null)
    or (provider='apple' and account_binding ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and order_id is not null and order_id ~ '^[0-9]{1,32}$'
        and (product->>'id') is not null and product->>'id' in ('au.com.docked.credits700.v1','au.com.docked.credits1900.v1',
            'au.com.docked.credits4900.v1','au.com.docked.credits9900.v1','au.com.docked.credits25000.v1','au.com.docked.credits50000.v1')
        and apple_net_refund_cents is not null and apple_net_refund_cents between 0 and refunded_cents)
  );
alter table commercial_billing.receipts drop constraint receipts_store_binding;
alter table commercial_billing.receipts rename constraint receipts_store_binding_six to receipts_store_binding;
insert into commercial_billing.products (id,credits,aud_cents,version,approved) values
  ('au.com.docked.credits25000.v1',25000,25000,'au-apple-credits-2026-12-10-v1',false),
  ('au.com.docked.credits50000.v1',50000,50000,'au-apple-credits-2026-12-10-v1',false);
