-- Intake can precede verification. Only reconciled cash allocations can fund a transfer.
set local lock_timeout='4s';
alter table commercial_billing.payout_requests alter column case_id drop not null;
alter table commercial_billing.payout_decisions add column verified_case uuid references commercial_billing.withdrawal_manual_decisions;
alter table commercial_billing.lots add column withdrawal_reserved bigint not null default 0 check(withdrawal_reserved>=0);

create table commercial_billing.payout_intakes (
  request_id uuid primary key references commercial_billing.payout_requests,
  member_id uuid not null references commercial_billing.accounts,
  assigned uuid not null references public.profiles,
  check(member_id<>assigned)
);
create index payout_intakes_member on commercial_billing.payout_intakes(member_id);
create index payout_intakes_assigned on commercial_billing.payout_intakes(assigned);
create table commercial_billing.payout_wallet_allocations (
  request_id uuid not null references commercial_billing.payout_intakes,
  lot_id uuid not null references commercial_billing.lots,
  credits bigint not null check(credits>0),
  origin text not null, provider text not null, sale_id uuid,
  primary key(request_id,lot_id)
);
create index payout_wallet_allocations_lot on commercial_billing.payout_wallet_allocations(lot_id);
-- Existing spenders also respect reservations during a rolling deployment. Refund
-- recovery can still remove the original balance. Releasing a hold never mints credits.
create function commercial_billing.protect_reserved_credits() returns trigger language plpgsql set search_path='' as $$
begin
  if new.remaining<old.remaining and new.refund_removed=old.refund_removed and new.remaining<new.withdrawal_reserved then
    raise exception 'Credits reserved for withdrawal review' using errcode='22003';
  end if;
  return new;
end$$;
create trigger protect_reserved_credits before update of remaining on commercial_billing.lots
for each row when(old.withdrawal_reserved>0) execute function commercial_billing.protect_reserved_credits();

create function commercial_billing.reviewable_wallet_lots(member uuid)
returns table(id uuid,available bigint,origin text,provider text,sale_id uuid,created_at timestamptz)
language sql stable set search_path='' as $$
  select l.id,greatest(l.remaining-l.withdrawal_reserved,0),
    case when l.source ~ '^closed-loop-v1:[0-9a-f-]{36}:[0-9]+$' then 'Card sale' when l.source=l.receipt then 'Store top-up' else 'Other wallet credit' end,
    r.provider,case when l.source ~ '^closed-loop-v1:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}:[0-9]+$' then split_part(l.source,':',2)::uuid end,l.created_at
  from commercial_billing.lots l join commercial_billing.receipts r on r.key=l.receipt
  where l.member_id=member and l.remaining>l.withdrawal_reserved and r.environment='commercial'
    and r.credited and r.state='PURCHASED' and r.refunded_cents=0 and r.apple_net_refund_cents=0
    and not exists(select from commercial_billing.recovery_cases h where h.state='OPEN' and (h.member_id=member or h.receipt=l.receipt))
$$;
create function commercial_billing.payout_member_case(member uuid)
returns table(id uuid,reviewer uuid,mask text,state text) language sql stable set search_path='' as $$
  select c.id,c.reviewer,c.mask,coalesce(d.outcome,'pending')
  from commercial_billing.withdrawal_manual_cases c join commercial_billing.withdrawal_evidence e on e.case_id=c.id
  left join commercial_billing.withdrawal_manual_decisions d on d.case_id=c.id
  where c.member_id=member and e.abandoned_at is null order by c.created_at desc,c.id desc limit 1
$$;
create function private.submit_wallet_review(requested uuid,amount bigint) returns void
language plpgsql security definer set search_path='' as $$
declare member uuid:=auth.uid(); reviewer_id uuid; need bigint:=amount; part bigint; item record; prior record;
begin
  if member is null or private.active_member_session() is not true or not exists(select from public.profiles p where p.id=member and p.disabled_at is null and upper(trim(p.country))='AU') then raise insufficient_privilege; end if;
  if requested is null or (amount between 1 and 1000000000) is not true then raise invalid_parameter_value; end if;
  perform 1 from commercial_billing.accounts where member_id=member for update;
  if not found then raise insufficient_privilege; end if;
  select i.member_id,r.credits into prior from commercial_billing.payout_requests r left join commercial_billing.payout_intakes i on i.request_id=r.id where r.id=requested;
  if found then
    if prior.member_id=member and prior.credits=amount then return; end if;
    raise invalid_parameter_value;
  end if;
  select r.reviewer into reviewer_id from commercial_billing.withdrawal_manual_reviewers r join public.profiles p on p.id=r.reviewer
    where r.reviewer<>member and p.disabled_at is null order by (r.reviewer=(select c.reviewer from commercial_billing.payout_member_case(member) c)) desc nulls last,r.granted_at,r.reviewer limit 1;
  if reviewer_id is null then raise exception 'Reviewer unavailable' using errcode='55000'; end if;
  perform 1 from commercial_billing.payout_settlements where member_id=member order by id for update;
  perform 1 from commercial_billing.lots where member_id=member and remaining>0 order by created_at,id for update;
  insert into commercial_billing.payout_requests(id,credits) values(requested,amount);
  insert into commercial_billing.payout_intakes values(requested,member,reviewer_id);
  for item in select * from commercial_billing.available_payout_settlements(member) where available>0 order by id loop
    part:=least(need,item.available);
    insert into commercial_billing.payout_allocations values(requested,item.id,part);
    need:=need-part; exit when need=0;
  end loop;
  if need>0 then
    for item in select * from commercial_billing.reviewable_wallet_lots(member) order by (sale_id is null),created_at,id loop
      part:=least(need,item.available);
      insert into commercial_billing.payout_wallet_allocations values(requested,item.id,part,item.origin,item.provider,item.sale_id);
      update commercial_billing.lots set withdrawal_reserved=withdrawal_reserved+part where id=item.id;
      need:=need-part; exit when need=0;
    end loop;
  end if;
  if need>0 then raise exception 'Insufficient available credits' using errcode='22003'; end if;
  insert into commercial_billing.payout_mail(request_id) values(requested);
end$$;

create function private.member_withdrawal_wallet() returns jsonb language plpgsql security definer set search_path='' as $$
declare member uuid:=auth.uid(); wallet jsonb:=private.payout_wallet(); additional bigint:=0; enabled boolean; items jsonb;
begin
  select exists(select from public.profiles where id=member and disabled_at is null and upper(trim(country))='AU') into enabled;
  if enabled then select coalesce(sum(available),0) into additional from commercial_billing.reviewable_wallet_lots(member); end if;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc,t.id desc),'[]') into items from (
    select r.id,r.credits,r.created_at,coalesce(d.outcome,'pending') status,mc.mask
    from commercial_billing.payout_intakes i join commercial_billing.payout_requests r on r.id=i.request_id
    left join commercial_billing.payout_decisions d on d.request_id=r.id
    left join commercial_billing.withdrawal_manual_cases mc on mc.id=d.verified_case where i.member_id=member
    union all select h.id,h.credits,h.created_at,h.status,h.mask from jsonb_to_recordset(wallet->'requests') as h(id uuid,credits bigint,created_at timestamptz,status text,mask text)
    order by created_at desc,id desc limit 50) t;
  return wallet||jsonb_build_object('requestable',case when enabled then (wallet->>'available')::bigint+additional else 0 end,'requests',items);
end$$;

create function private.withdrawal_request_details(ticket uuid default null) returns table(
  id uuid,case_id uuid,credits bigint,mask text,status text,created_at timestamptz,verification text,sources jsonb,can_approve boolean)
language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.withdrawal_review_actor();
begin
  return query select r.id,coalesce(d.verified_case,c.id,legacy.id),r.credits,coalesce(c.mask,legacy.mask),coalesce(d.outcome,'pending'),r.created_at,
    case when verified.id is not null then 'Verified' when c.state='pending' then 'Pending verification' when c.id is null and legacy.id is null then 'Not submitted' else 'Verification requires review' end,
    (select coalesce(jsonb_agg(to_jsonb(s) order by s.origin,s.reference),'[]') from (
      select a.credits,case when st.source='funded_aud_prize' then 'Funded AUD prize' else 'Settled AUD card sale' end origin,'Westpac' provider,st.source_reference reference,case when st.blocked then 'On hold' else 'Settled' end funding
      from commercial_billing.payout_allocations a join commercial_billing.payout_settlements st on st.id=a.settlement_id where a.request_id=r.id
      union all select w.credits,w.origin,w.provider,coalesce(w.sale_id,w.lot_id)::text,'In-app funding' from commercial_billing.payout_wallet_allocations w where w.request_id=r.id) s),
    verified.id is not null and r.credits=(select coalesce(sum(a.credits),0) from commercial_billing.payout_allocations a join commercial_billing.payout_settlements st on st.id=a.settlement_id where a.request_id=r.id and not st.blocked)
    from commercial_billing.payout_requests r left join commercial_billing.payout_intakes i on i.request_id=r.id
    left join commercial_billing.withdrawal_manual_cases legacy on legacy.id=r.case_id
    left join commercial_billing.payout_decisions d on d.request_id=r.id
    left join lateral commercial_billing.payout_member_case(i.member_id) c on true
    left join lateral (select commercial_billing.current_payout_case(coalesce(i.member_id,legacy.member_id)) id) verified on true
    where coalesce(c.reviewer,i.assigned,legacy.reviewer)=actor and coalesce(i.member_id,legacy.member_id)<>actor
      and (ticket is null or ticket in(r.id,c.id,legacy.id,d.verified_case))
    order by (d.outcome is null) desc,r.created_at desc,r.id desc limit 100;
end$$;

create function private.decide_withdrawal_request(requested uuid,decision text) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.withdrawal_review_actor(); intake commercial_billing.payout_intakes; prior text; verified uuid; amount bigint; matched bigint; assigned uuid;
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
    verified:=commercial_billing.current_payout_case(intake.member_id);
    perform 1 from commercial_billing.withdrawal_evidence where case_id=verified for share;
    perform 1 from commercial_billing.payout_allocations a join commercial_billing.payout_settlements s on s.id=a.settlement_id where a.request_id=requested order by s.id for share of s;
    select credits into amount from commercial_billing.payout_requests where id=requested;
    select coalesce(sum(a.credits),0) into matched from commercial_billing.payout_allocations a join commercial_billing.payout_settlements s on s.id=a.settlement_id where a.request_id=requested and not s.blocked;
    if verified is null or verified is distinct from commercial_billing.current_payout_case(intake.member_id) or matched<>amount then
      raise exception 'Verified bank and fully settled funding required' using errcode='55000';
    end if;
  else
    update commercial_billing.lots l set withdrawal_reserved=l.withdrawal_reserved-a.credits
      from commercial_billing.payout_wallet_allocations a where a.request_id=requested and a.lot_id=l.id;
  end if;
  insert into commercial_billing.payout_decisions(request_id,reviewer,outcome,verified_case) values(requested,actor,decision,verified);
end$$;

-- The existing payment-details gate and support mail worker also serve new intakes.
do $adapt$
declare body text;
begin
  select pg_get_functiondef('private.approved_payout_bank(uuid)'::regprocedure) into body;
  if strpos(body,'on mc.id=r.case_id')=0 then raise exception 'Unexpected payout bank definition'; end if;
  execute replace(body,'on mc.id=r.case_id','on mc.id=coalesce(r.case_id,(select d0.verified_case from commercial_billing.payout_decisions d0 where d0.request_id=r.id))');
  select pg_get_functiondef('commercial_billing.bind_payout_transfer()'::regprocedure) into body;
  if strpos(body,'new.case_id<>r.case_id')=0 then raise exception 'Unexpected payout transfer definition'; end if;
  execute replace(body,'new.case_id<>r.case_id','new.case_id is distinct from coalesce(r.case_id,(select d0.verified_case from commercial_billing.payout_decisions d0 where d0.request_id=r.id))');
  select pg_get_functiondef('public.docked_payout_mail(uuid,text)'::regprocedure) into body;
  if strpos(body,'''caseId'',r.case_id')=0 then raise exception 'Unexpected payout mail definition'; end if;
  execute replace(body,'''caseId'',r.case_id','''caseId'',coalesce(r.case_id,r.id)');
end $adapt$;

do $acl$
declare t regclass; f regprocedure; g record;
begin
  foreach t in array array['commercial_billing.payout_intakes'::regclass,'commercial_billing.payout_wallet_allocations'::regclass] loop
    execute format('alter table %s enable row level security',t);
    execute format('create trigger immutable_payout before update or delete on %s for each row execute function commercial_billing.immutable()',t);
    execute format('revoke all on %s from public',t);
    for g in select distinct rolname from pg_class c cross join lateral aclexplode(c.relacl) a join pg_roles gr on gr.oid=a.grantee where c.oid=t and a.grantee<>c.relowner loop execute format('revoke all on %s from %I',t,g.rolname); end loop;
  end loop;
  foreach f in array array['commercial_billing.reviewable_wallet_lots(uuid)'::regprocedure,'commercial_billing.protect_reserved_credits()'::regprocedure,'commercial_billing.payout_member_case(uuid)'::regprocedure,'private.member_withdrawal_wallet()'::regprocedure,'private.submit_wallet_review(uuid,bigint)'::regprocedure,'private.withdrawal_request_details(uuid)'::regprocedure,'private.decide_withdrawal_request(uuid,text)'::regprocedure] loop
    execute format('revoke all on function %s from public',f);
    for g in select distinct rolname from pg_proc p cross join lateral aclexplode(p.proacl) a join pg_roles gr on gr.oid=a.grantee where p.oid=f and a.grantee<>p.proowner loop execute format('revoke all on function %s from %I',f,g.rolname); end loop;
  end loop;
end $acl$;
grant execute on function private.member_withdrawal_wallet(),private.submit_wallet_review(uuid,bigint),private.withdrawal_request_details(uuid),private.decide_withdrawal_request(uuid,text) to docked_app;

-- The outcome row is the single terminal decision for both staff and member actions.
alter table commercial_billing.payout_decisions add column cancelled_by uuid references commercial_billing.accounts(member_id);
alter table commercial_billing.payout_decisions alter column reviewer drop not null;
alter table commercial_billing.payout_decisions drop constraint payout_decisions_outcome_check;
alter table commercial_billing.payout_decisions add constraint payout_decisions_outcome_check check (
  (outcome in ('approved','declined') and reviewer is not null and cancelled_by is null)
  or (outcome='cancelled' and cancelled_by is not null and reviewer is null and verified_case is null)
);
do $cash$
declare body text;
begin
  select pg_get_functiondef('commercial_billing.available_payout_settlements(uuid)'::regprocedure) into body;
  if strpos(body,'d.outcome is distinct from ''declined''')=0 then raise exception 'Unexpected settlement reservation definition'; end if;
  execute replace(body,'d.outcome is distinct from ''declined''','(d.outcome is null or d.outcome=''approved'')');
end $cash$;

create function private.cancel_withdrawal_request(requested uuid) returns void
language plpgsql security definer set search_path='' as $$
declare member uuid:=auth.uid(); prior text;
begin
  if member is null or private.active_member_session() is not true then raise insufficient_privilege; end if;
  perform 1 from commercial_billing.payout_requests r left join commercial_billing.payout_intakes i on i.request_id=r.id
    left join commercial_billing.withdrawal_manual_cases c on c.id=r.case_id
    where r.id=requested and coalesce(i.member_id,c.member_id)=member;
  if not found then raise insufficient_privilege; end if;
  perform 1 from commercial_billing.accounts where member_id=member for update;
  select outcome into prior from commercial_billing.payout_decisions where request_id=requested;
  if found then
    if prior='cancelled' then return; end if;
    raise exception 'Request already decided' using errcode='55000';
  end if;
  update commercial_billing.lots l set withdrawal_reserved=l.withdrawal_reserved-a.credits
    from commercial_billing.payout_wallet_allocations a where a.request_id=requested and a.lot_id=l.id;
  insert into commercial_billing.payout_decisions(request_id,outcome,cancelled_by) values(requested,'cancelled',member);
end$$;
revoke all on function private.cancel_withdrawal_request(uuid) from public,anon,authenticated,service_role;
grant execute on function private.cancel_withdrawal_request(uuid) to docked_app;
