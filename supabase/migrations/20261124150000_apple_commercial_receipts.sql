-- Existing receipts retain their key, charge, member binding and product snapshot.
-- New Apple product rows stay dormant until an operator approves their exact IDs.
alter table commercial_billing.receipts
  add column provider text not null default 'google' check (provider in ('google','apple')),
  add column apple_net_refund_cents bigint,
  drop constraint receipts_account_binding_check,
  add constraint receipts_store_binding check (
    (provider='google' and account_binding ~ '^[0-9a-f]{64}$' and apple_net_refund_cents is null)
    or (provider='apple' and account_binding ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and order_id is not null and order_id ~ '^[0-9]{1,32}$'
        and (product->>'id') is not null and product->>'id' in ('au.com.docked.credits700.v1','au.com.docked.credits1900.v1',
            'au.com.docked.credits4900.v1','au.com.docked.credits9900.v1')
        and apple_net_refund_cents is not null and apple_net_refund_cents between 0 and refunded_cents)
  );

create or replace function commercial_billing.receipt_guard() returns trigger language plpgsql set search_path='' as $$
begin
 if (new.key,new.provider,new.member_id,new.account_binding,new.environment,new.product) is distinct from
    (old.key,old.provider,old.member_id,old.account_binding,old.environment,old.product)
 or (old.order_id is not null and new.order_id is distinct from old.order_id)
 or (old.gross_cents is not null and new.gross_cents is distinct from old.gross_cents)
 or (old.money_recorded and not new.money_recorded) or (old.credited and not new.credited)
 or new.refunded_cents<old.refunded_cents then raise exception 'Commercial receipt binding and accounting evidence immutable'; end if;
 return new;
end$$;

insert into commercial_billing.products (id,credits,aud_cents,version,approved) values
 ('au.com.docked.credits700.v1',700,700,'au-apple-credits-2026-11-24-v1',false),
 ('au.com.docked.credits1900.v1',1900,1900,'au-apple-credits-2026-11-24-v1',false),
 ('au.com.docked.credits4900.v1',4900,4900,'au-apple-credits-2026-11-24-v1',false),
 ('au.com.docked.credits9900.v1',9900,9900,'au-apple-credits-2026-11-24-v1',false);

create index commercial_receipts_provider_due on commercial_billing.receipts(provider,environment,next_reconcile_at,key);
