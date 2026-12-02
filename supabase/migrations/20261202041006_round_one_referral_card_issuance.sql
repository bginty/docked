-- This scoped approval can only issue cards for an already-qualified, reserved Round 1 award.
do $$ begin
 if (select md5(replace(prosrc,E'\r','')) from pg_proc where oid='commercial_billing.card_guard()'::regprocedure)
   is distinct from '603187b1c935252ce43a73293f97bef9' then raise exception 'Unexpected current card issuance guard'; end if;
end $$;

create function commercial_billing.current_round_one_pack(p_id uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from private.referral_round_one_awards a
  join private.referral_spins t on t.id=a.spin
  join private.referral_signups s on s.joined=t.joined
  where a.spin=p_id and t.pack=p_id and s.campaign_version='round-one-2027'
    and a.allocation_txid=txid_current() and t.standard_txid=txid_current())
$$;
revoke all on function commercial_billing.current_round_one_pack(uuid) from public,anon,authenticated,service_role,docked_app,docked_beta_app;
grant execute on function commercial_billing.current_round_one_pack(uuid) to docked_commercial_app;

create or replace function commercial_billing.card_guard() returns trigger language plpgsql set search_path='' as $$
declare
 d commercial_billing.definitions; p commercial_billing.packs; c commercial_billing.control;
 expiry_key text := 'validUntil';
begin
 if tg_op='UPDATE' then
  if (to_jsonb(new)-array['owner_id','locked'])<>(to_jsonb(old)-array['owner_id','locked']) then raise exception 'Permanent card identity immutable'; end if;
 else
  select * into strict c from commercial_billing.lock_control();
  if not c.issuance_enabled then raise exception 'Permanent issuance disabled'; end if;
  select * into strict p from commercial_billing.packs where id=new.pack for update;
  select * into strict d from commercial_billing.definitions where id=new.definition for update;
  if p.core_reward_id=p.id and c.rolling_core_enabled and c.approvals ? 'dailyCoreValidUntil'
     and p.price=0 and p.funding='[]'::jsonb and p.product->>'id'='daily-core-3' and d.rarity='CORE'
  then
   -- Plan the restricted evidence query only for a candidate daily Core issuance.
   if exists(select 1 from commercial_billing.core_rewards r where r.id=p.id and r.member_id=p.member_id
       and r.sport=p.product->>'sport' and r.origin='daily' and r.card_count=3 and starts_with(r.claim_key,'rolling:')
       and r.issued_txid=txid_current())
   then expiry_key:='dailyCoreValidUntil'; end if;
  elsif p.referral_spin_id=p.id and p.price=0 and p.funding='[]'::jsonb
     and p.product->>'type'='STANDARD' and p.product->>'cards' in ('1','3','9')
     and commercial_billing.current_round_one_pack(p.id)
  then expiry_key:='referralPackValidUntil';
  elsif p.award_id is not null and (c.environment='commercial' or c.approvals ? 'ownerPackAwardValidUntil')
  then
   if p.core_reward_id is not null or p.price<>0 or p.funding<>'[]'::jsonb or not exists(
    select 1 from commercial_billing.pack_awards a where a.id=p.award_id and a.member_id=p.member_id
      and a.issuance_txid=txid_current() and a.products->p.award_index=p.product)
   then raise exception 'Validated Owner pack award required'; end if;
   expiry_key:='ownerPackAwardValidUntil';
  elsif p.price>0 and p.core_reward_id is null and p.award_id is null and c.approvals ? 'paidPackValidUntil'
     and p.product->>'type' in ('STANDARD','PREMIUM') and p.product->>'sport' in ('afl','nfl','nrl')
     and p.product->>'cards' in ('1','3','9') and p.product->>'priceCredits'=p.price::text
     and jsonb_array_length(p.funding)>0
  then expiry_key:='paidPackValidUntil';
  end if;
  if c.policy_version<>'commercial-closed-loop-2026-11-01-v1'
   or coalesce((c.approvals->>expiry_key)::timestamptz,'-infinity')<=clock_timestamp()
   or exists(select 1 from unnest(array['owner','legal','googlePlay','privacy','retention','refundRecovery','playerRights','supplyReconciliation']) k where coalesce(length(c.approvals->>k),0)<8)
   or exists(select 1 from unnest(array['withdrawals','prizes','paidEntry','nba']) k where c.approvals->k is distinct from 'false'::jsonb)
  then raise exception 'Commercial approvals required'; end if;
  if p.issuance_txid<>txid_current() or p.opened_at is not null or p.member_id<>new.owner_id
   or p.product->>'sport' is distinct from d.sport or new.slot>=(p.product->>'cards')::int
   or p.draw_evidence->new.slot->>'rarity' is distinct from d.rarity
   then raise exception 'Card must match the current purchased pack and committed draw'; end if;
  if exists(select 1 from commercial_billing.cards x join commercial_billing.definitions y on y.id=x.definition where x.pack=p.id and y.player_id=d.player_id)
   then raise exception 'Duplicate pack player'; end if;
  if not d.approved or new.serial<>d.issued+1 or new.serial>d.lifetime_cap then raise exception 'Supply exhausted or definition not approved'; end if;
  update commercial_billing.definitions set issued=new.serial where id=d.id;
 end if; return new;
end $$;
