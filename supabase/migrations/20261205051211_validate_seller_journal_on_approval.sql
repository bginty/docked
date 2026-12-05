set local lock_timeout='4s';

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
      -- Check both legs while this function can read the ledger. At COMMIT the caller
      -- has only the reviewer RPC grant. Restore normal deferral for subsequent writes.
      set constraints commercial_billing.commercial_balanced immediate;
      set constraints commercial_billing.commercial_balanced deferred;
    end if;
  else
    update commercial_billing.lots l set withdrawal_reserved=l.withdrawal_reserved-a.credits
      from commercial_billing.payout_wallet_allocations a where a.request_id=requested and a.lot_id=l.id;
  end if;
  insert into commercial_billing.payout_decisions(request_id,reviewer,outcome,verified_case) values(requested,actor,decision,verified);
end$function$
;
