set local lock_timeout='4s';

-- A seller lot must trace to the buyer's payment in this completed sale and the ownership transfer.
-- The store receipt remains in the original purchase ledger. Docked funds the manual seller payment.
create function commercial_billing.payable_seller_parts(requested uuid) returns table(lot_id uuid, amount bigint)
language sql stable set search_path='' as $$
  select w.lot_id,w.credits
  from commercial_billing.payout_wallet_allocations w
  join commercial_billing.payout_intakes i on i.request_id=w.request_id
  join commercial_billing.lots l on l.id=w.lot_id and l.member_id=i.member_id
  join commercial_billing.listings s on s.id=w.sale_id and s.seller=i.member_id
  join commercial_billing.receipts receipt on receipt.key=l.receipt and receipt.provider=w.provider
  where w.request_id=requested and w.origin='Card sale'
    and s.state='SOLD' and s.sold_at is not null and s.buyer<>s.seller and s.net>0 and s.fee>=0 and s.net+s.fee=s.price
    and w.credits<=least(l.original,l.remaining,l.withdrawal_reserved,s.net)
    and receipt.environment='commercial' and receipt.credited and receipt.money_recorded and receipt.gross_cents>0
    and receipt.state='PURCHASED' and receipt.refunded_cents=0
    and (receipt.provider<>'apple' or receipt.apple_net_refund_cents=0)
    and not exists(select from commercial_billing.recovery_cases h where h.state='OPEN' and (h.receipt=l.receipt or h.member_id=i.member_id))
    and exists(select from jsonb_array_elements(s.funding) with ordinality f(part,ordinal)
      join commercial_billing.lots spent on spent.id::text=f.part->>'lot' and spent.member_id=s.buyer and spent.receipt=f.part->>'receipt'
      where l.source='closed-loop-v1:'||s.id||':'||(f.ordinal-1) and f.part->>'receipt'=l.receipt)
    and exists(select from commercial_billing.ownership_events ev where ev.reference='sale:'||s.id and ev.card=s.card
      and ev.from_member=s.seller and ev.to_member=s.buyer)
    and not exists(select from commercial_billing.payout_settlements settled where settled.source='settled_aud_sale' and settled.source_reference=s.id::text)
$$;
revoke all on function commercial_billing.payable_seller_parts(uuid) from public, anon, authenticated, service_role, docked_app;

CREATE OR REPLACE FUNCTION private.decide_withdrawal_request(requested uuid, decision text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=private.withdrawal_review_actor(); intake commercial_billing.payout_intakes; prior text; verified uuid; amount bigint; matched bigint; assigned uuid; sale_amount bigint; debited bigint; journal_id text:='seller-payout:'||requested;
begin
  if decision is null or decision not in ('approved','declined') then raise invalid_parameter_value; end if;
  select * into intake from commercial_billing.payout_intakes where request_id=requested;
  if not found then perform private.review_payout(requested,decision); return; end if;
  perform 1 from commercial_billing.accounts where member_id=intake.member_id for update;
  select c.reviewer into assigned from commercial_billing.payout_member_case(intake.member_id) c;
  if actor=intake.member_id or actor is distinct from coalesce(assigned,intake.assigned) then raise insufficient_privilege; end if;
  select outcome into prior from commercial_billing.payout_decisions where request_id=requested;
  if found then
    if prior=decision then return; end if;
    raise exception 'Decision already recorded' using errcode='55000';
  end if;
  if decision='approved' then
    if not exists(select from public.profiles p where p.id=intake.member_id and p.disabled_at is null and upper(trim(p.country))='AU') then raise insufficient_privilege; end if;
    verified:=commercial_billing.current_payout_case(intake.member_id);
    perform 1 from commercial_billing.withdrawal_evidence where case_id=verified for share;
    perform 1 from commercial_billing.payout_allocations a join commercial_billing.payout_settlements s on s.id=a.settlement_id where a.request_id=requested order by s.id for share of s;
    select credits into amount from commercial_billing.payout_requests where id=requested;
    select coalesce(sum(a.credits),0) into matched from commercial_billing.payout_allocations a join commercial_billing.payout_settlements s on s.id=a.settlement_id where a.request_id=requested and not s.blocked;
    perform 1 from commercial_billing.receipts receipt where receipt.key in (
      select l.receipt from commercial_billing.lots l join commercial_billing.payout_wallet_allocations w on w.lot_id=l.id where w.request_id=requested
    ) order by receipt.key for share;
    perform 1 from commercial_billing.lots l join commercial_billing.payout_wallet_allocations w on w.lot_id=l.id
      where w.request_id=requested order by l.id for update of l;
    select coalesce(sum(p.amount),0) into sale_amount from commercial_billing.payable_seller_parts(requested) p;
    if verified is null or verified is distinct from commercial_billing.current_payout_case(intake.member_id) or matched+sale_amount<>amount then
      raise exception 'Verified bank and eligible sale or prize proceeds required' using errcode='55000';
    end if;
    if sale_amount>0 then
      with debit as (
        update commercial_billing.lots l set remaining=l.remaining-p.amount,withdrawal_reserved=l.withdrawal_reserved-p.amount
        from commercial_billing.payable_seller_parts(requested) p where l.id=p.lot_id returning p.amount
      ) select sum(debit.amount) into debited from debit;
      if debited is distinct from sale_amount then raise exception 'Sale funding changed during review' using errcode='55000'; end if;
      insert into commercial_billing.journals(id,unit,actor,reason) values(journal_id,'CREDITS',actor::text,'Approved seller proceeds for manual AUD withdrawal');
      insert into commercial_billing.lines(journal,n,account,amount) values
        (journal_id,0,'member:'||intake.member_id,-sale_amount),(journal_id,1,'system:seller-payouts',sale_amount);
    end if;
  else
    update commercial_billing.lots l set withdrawal_reserved=l.withdrawal_reserved-a.credits
      from commercial_billing.payout_wallet_allocations a where a.request_id=requested and a.lot_id=l.id;
  end if;
  insert into commercial_billing.payout_decisions(request_id,reviewer,outcome,verified_case) values(requested,actor,decision,verified);
end$function$
;

CREATE OR REPLACE FUNCTION private.withdrawal_request_details(ticket uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, case_id uuid, credits bigint, mask text, status text, created_at timestamp with time zone, verification text, sources jsonb, can_approve boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare review_actor uuid:=private.withdrawal_review_actor();
begin
  return query select r.id,coalesce(d.verified_case,c.id,legacy.id),r.credits,coalesce(c.mask,legacy.mask),case when payment.withdrawal_ref is not null and d.outcome='approved' then 'paid' else coalesce(d.outcome,'pending') end,r.created_at,
    case when verified.id is not null then 'Verified' when c.state='pending' then 'Pending verification' when c.id is null and legacy.id is null then 'Not submitted' else 'Verification requires review' end,
    (select coalesce(jsonb_agg(to_jsonb(s) order by s.origin,s.reference),'[]') from (
      select a.credits,case when st.source='funded_aud_prize' then 'Funded AUD prize' else 'Settled AUD card sale' end origin,'Westpac' provider,st.source_reference reference,case when st.blocked then 'On hold' else 'Settled' end funding
      from commercial_billing.payout_allocations a join commercial_billing.payout_settlements st on st.id=a.settlement_id where a.request_id=r.id
      union all select w.credits,w.origin,w.provider,coalesce(w.sale_id,w.lot_id)::text,case when w.sale_id is null then 'In-app funding' when d.outcome='approved' or exists(select from commercial_billing.payable_seller_parts(r.id) part where part.lot_id=w.lot_id) then 'Seller proceeds · Docked pays' else 'Sale funding requires review' end from commercial_billing.payout_wallet_allocations w where w.request_id=r.id) s),
    verified.id is not null and (i.member_id is null or exists(select from public.profiles p where p.id=i.member_id and upper(trim(p.country))='AU')) and r.credits=coalesce((select sum(amount) from commercial_billing.payable_seller_parts(r.id)),0)+(select coalesce(sum(a.credits),0) from commercial_billing.payout_allocations a join commercial_billing.payout_settlements st on st.id=a.settlement_id where a.request_id=r.id and not st.blocked)
    from commercial_billing.payout_requests r left join commercial_billing.payout_intakes i on i.request_id=r.id
    left join commercial_billing.withdrawal_manual_cases legacy on legacy.id=r.case_id
    left join commercial_billing.payout_decisions d on d.request_id=r.id
    left join commercial_billing.withdrawal_transfer_links payment on payment.withdrawal_ref=r.id::text
    left join lateral commercial_billing.payout_member_case(i.member_id) c on true
    left join lateral (select commercial_billing.current_payout_case(coalesce(i.member_id,legacy.member_id)) id) verified on true
    where coalesce(c.reviewer,i.assigned,legacy.reviewer)=review_actor and coalesce(i.member_id,legacy.member_id)<>review_actor
      and (ticket is null or ticket in(r.id,c.id,legacy.id,d.verified_case))
    order by (d.outcome is null) desc,r.created_at desc,r.id desc limit 100;
end$function$
;

CREATE OR REPLACE FUNCTION private.member_withdrawal_wallet()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare member uuid:=auth.uid(); wallet jsonb:=private.payout_wallet(); additional bigint:=0; enabled boolean; items jsonb;
begin
  select exists(select from public.profiles where id=member and disabled_at is null and upper(trim(country))='AU') into enabled;
  if enabled then select coalesce(sum(available),0) into additional from commercial_billing.reviewable_wallet_lots(member); end if;
  select coalesce(jsonb_agg((case when t.status='approved' and exists(select from commercial_billing.withdrawal_transfer_links x where x.withdrawal_ref=t.id::text) then to_jsonb(t)||jsonb_build_object('status','paid') else to_jsonb(t) end) order by t.created_at desc,t.id desc),'[]') into items from (
    select r.id,r.credits,r.created_at,coalesce(d.outcome,'pending') status,mc.mask
    from commercial_billing.payout_intakes i join commercial_billing.payout_requests r on r.id=i.request_id
    left join commercial_billing.payout_decisions d on d.request_id=r.id
    left join commercial_billing.withdrawal_manual_cases mc on mc.id=d.verified_case where i.member_id=member
    union all select h.id,h.credits,h.created_at,h.status,h.mask from jsonb_to_recordset(wallet->'requests') as h(id uuid,credits bigint,created_at timestamptz,status text,mask text)
    order by created_at desc,id desc limit 50) t;
  return wallet||jsonb_build_object('requestable',case when enabled then (wallet->>'available')::bigint+additional else 0 end,'requests',items);
end$function$
;

CREATE OR REPLACE FUNCTION private.approved_payout_bank(requested uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=private.withdrawal_review_actor(); c commercial_billing.withdrawal_manual_cases; details bytea; k text;
begin
  select mc.* into c from commercial_billing.payout_requests r join commercial_billing.withdrawal_manual_cases mc on mc.id=coalesce(r.case_id,(select d0.verified_case from commercial_billing.payout_decisions d0 where d0.request_id=r.id))
    join commercial_billing.payout_decisions d on d.request_id=r.id and d.outcome='approved'
    where r.id=requested and mc.reviewer=actor;
  if not found or commercial_billing.current_payout_case(c.member_id) is distinct from c.id then raise insufficient_privilege; end if;
  if exists(select from commercial_billing.withdrawal_transfer_links where withdrawal_ref=requested::text)
    or exists(select from commercial_billing.payout_allocations a join commercial_billing.payout_settlements s on s.id=a.settlement_id
      where a.request_id=requested and s.blocked) then raise insufficient_privilege; end if;
  if exists(select from commercial_billing.payout_wallet_allocations w
    join commercial_billing.lots l on l.id=w.lot_id join commercial_billing.receipts rc on rc.key=l.receipt
    where w.request_id=requested and (rc.state<>'PURCHASED' or rc.refunded_cents<>0 or (rc.provider='apple' and rc.apple_net_refund_cents is distinct from 0)
      or exists(select from commercial_billing.recovery_cases h where h.receipt=l.receipt and h.state='OPEN'))) then
    raise exception 'Original sale funding is under review' using errcode='55000';
  end if;
  select bank_details into strict details from commercial_billing.withdrawal_evidence where case_id=c.id;
  select decrypted_secret into strict k from vault.decrypted_secrets where name='withdrawal-evidence-v1';
  insert into commercial_billing.withdrawal_evidence_access(case_id,reviewer,item) values(c.id,actor,'bank');
  return extensions.pgp_sym_decrypt(details,k)::jsonb;
end$function$;
