-- One dedicated, posted Westpac credit is reconciled to one completed cash
-- sale or cash award. The payee and payout amount come from the source.
set local lock_timeout='3s';

create table commercial_billing.payout_reconciliations (
  settlement_id uuid primary key references commercial_billing.payout_settlements,
  source_record uuid not null,
  verified_case uuid not null references commercial_billing.withdrawal_manual_decisions,
  reviewer uuid not null,
  posted_cents bigint not null check (posted_cents between 1 and 1000000000),
  recorded_at timestamptz not null default clock_timestamp()
);
alter table commercial_billing.payout_reconciliations enable row level security;
create trigger immutable_reconciliations before update or delete on commercial_billing.payout_reconciliations
for each row execute function commercial_billing.immutable();

create function private.reconcile_payout(ticket uuid, kind text, source_id uuid, bank_reference text, posted_cents bigint)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=private.withdrawal_review_actor();
  member uuid; ref text:=upper(trim(bank_reference)); source_key text;
  payout bigint; expected numeric; settled uuid; sale commercial_billing.listings; award record;
begin
  if (ref ~ '^[A-Z0-9][A-Z0-9-]{2,79}$') is not true
    or (posted_cents between 1 and 1000000000) is not true or source_id is null then raise invalid_parameter_value; end if;
  select c.member_id into member from commercial_billing.withdrawal_manual_cases c
    where c.id=ticket and c.reviewer=actor and c.member_id<>actor;
  if member is null then raise insufficient_privilege; end if;
  perform 1 from commercial_billing.accounts where member_id=member for update;
  if not found or commercial_billing.current_payout_case(member) is distinct from ticket then raise insufficient_privilege; end if;
  if kind='settled_aud_sale' then
    select * into sale from commercial_billing.listings where id=source_id and seller=member and state='SOLD' for share;
    -- Require the closed sale's own independent bank funding and ownership
    -- transfer. A bank reference supplied afterwards cannot convert store lots.
    if not found or sale.sold_at is null or sale.buyer is null or sale.buyer=member
      or (sale.net>0 and sale.fee>=0 and sale.net+sale.fee=sale.price) is not true
      or sale.funding is distinct from jsonb_build_array(jsonb_build_object('provider','westpac','currency','AUD','reference',ref,'amount',sale.price))
      or not exists(select from commercial_billing.ownership_events where card=sale.card and from_member=member and to_member=sale.buyer and reference='sale:'||source_id)
      or exists(select from commercial_billing.lots where source like 'closed-loop-v1:'||source_id||':%')
    then raise exception 'No matching settled cash sale' using errcode='22023'; end if;
    expected:=sale.price; payout:=sale.net; source_key:=source_id::text;
  elsif kind='funded_aud_prize' then
    select a.prize_id,p.value into award from private.prize_award_events a
      join private.competition_prizes p on p.id=a.prize_id and p.competition_id=a.competition_id
      where a.id=source_id and a.candidate_member_id=member and a.state='APPROVED'
        and p.currency='AUD' and p.value>0 and not exists(select from private.prize_award_events n where n.previous_id=a.id)
      for update of a;
    if not found or exists(select from private.prize_award_events n where n.previous_id=source_id)
    then raise exception 'No current approved AUD award' using errcode='22023'; end if;
    expected:=award.value*100; source_key:=award.prize_id::text||':'||member::text;
    if expected<>posted_cents then raise invalid_parameter_value; end if;
    payout:=posted_cents;
  else raise invalid_parameter_value; end if;
  if expected<>posted_cents then raise exception 'Statement amount does not match source' using errcode='22023'; end if;
  insert into commercial_billing.payout_settlements(member_id,source,source_reference,settlement_reference,credits)
    values(member,kind,source_key,'westpac:'||ref,payout) on conflict do nothing returning id into settled;
  if settled is null then
    select s.id into settled from commercial_billing.payout_settlements s
      join commercial_billing.payout_reconciliations r on r.settlement_id=s.id
      where s.source=kind and s.source_reference=source_key and s.settlement_reference='westpac:'||ref
        and s.member_id=member and s.credits=payout and r.posted_cents=reconcile_payout.posted_cents and not s.blocked;
    if settled is null then raise exception 'Funding or award already reconciled' using errcode='23505'; end if;
  else
    insert into commercial_billing.payout_reconciliations(settlement_id,source_record,verified_case,reviewer,posted_cents)
      values(settled,source_id,ticket,actor,posted_cents);
  end if;
  return settled;
end$$;

-- A subsequent award correction freezes the original entitlement, even when a
-- member has already reserved it. APPROVED -> AWARDED for the same member is normal.
create function commercial_billing.hold_revised_award() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.previous_id is not null then
    perform 1 from private.prize_award_events where id=new.previous_id for update;
    update commercial_billing.payout_settlements s set blocked=true
      from private.prize_award_events prior
      where prior.id=new.previous_id and s.source='funded_aud_prize'
        and s.source_reference=prior.prize_id::text||':'||prior.candidate_member_id::text
        and (new.state not in ('APPROVED','AWARDED') or
          (new.prize_id,new.candidate_member_id,new.competition_id) is distinct from
          (prior.prize_id,prior.candidate_member_id,prior.competition_id)) and not s.blocked;
  end if;
  return new;
end$$;
create trigger hold_revised_cash_award after insert on private.prize_award_events
for each row execute function commercial_billing.hold_revised_award();

do $$
declare g name; f regprocedure;
begin
  revoke all on commercial_billing.payout_reconciliations from public;
  for g in select distinct r.rolname from pg_class c cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid=a.grantee
    where c.oid='commercial_billing.payout_reconciliations'::regclass and a.grantee<>c.relowner
  loop execute format('revoke all on commercial_billing.payout_reconciliations from %I',g); end loop;
  foreach f in array array['private.reconcile_payout(uuid,text,uuid,text,bigint)'::regprocedure,'commercial_billing.hold_revised_award()'::regprocedure] loop
    execute format('revoke all on function %s from public',f);
    for g in select distinct r.rolname from pg_proc p cross join lateral aclexplode(p.proacl) a join pg_roles r on r.oid=a.grantee
      where p.oid=f and a.grantee<>p.proowner loop execute format('revoke all on function %s from %I',f,g); end loop;
  end loop;
end$$;
grant execute on function private.reconcile_payout(uuid,text,uuid,text,bigint) to docked_app;
