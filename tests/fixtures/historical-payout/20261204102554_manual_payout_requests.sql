-- Cash entitlements are recorded by settlement reconciliation in AUD cents (one cent per credit).
-- The store ledger cannot create these entries. A request never changes a store purchase or receipt.
set local lock_timeout = '3s';

create table commercial_billing.payout_settlements (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references commercial_billing.accounts,
  source text not null check (source in ('settled_aud_sale','funded_aud_prize')),
  source_reference text not null check (length(trim(source_reference)) between 1 and 160),
  settlement_reference text not null check (length(trim(settlement_reference)) between 1 and 160),
  credits bigint not null check (credits between 1 and 1000000000),
  blocked boolean not null default false,
  unique (source,source_reference),
  unique (settlement_reference)
);
create index payout_settlements_member on commercial_billing.payout_settlements(member_id,id);
create function commercial_billing.protect_payout_settlement() returns trigger
language plpgsql set search_path='' as $$
begin
  if tg_op='DELETE' or (to_jsonb(new)-'blocked') is distinct from (to_jsonb(old)-'blocked') then
    raise exception 'Settled amount and ownership are immutable';
  end if;
  return new;
end$$;
create trigger protect_payout_settlement before update or delete on commercial_billing.payout_settlements
for each row execute function commercial_billing.protect_payout_settlement();

create table commercial_billing.payout_requests (
  id uuid primary key,
  case_id uuid not null references commercial_billing.withdrawal_manual_decisions,
  credits bigint not null check (credits between 1 and 1000000000),
  created_at timestamptz not null default clock_timestamp()
);
create index payout_requests_case on commercial_billing.payout_requests(case_id,created_at desc);
create table commercial_billing.payout_allocations (
  request_id uuid not null references commercial_billing.payout_requests,
  settlement_id uuid not null references commercial_billing.payout_settlements,
  credits bigint not null check (credits>0),
  primary key(request_id,settlement_id)
);
create index payout_allocations_settlement on commercial_billing.payout_allocations(settlement_id);
create table commercial_billing.payout_decisions (
  request_id uuid primary key references commercial_billing.payout_requests,
  reviewer uuid not null,
  outcome text not null check (outcome in ('approved','declined')),
  decided_at timestamptz not null default clock_timestamp()
);
create table commercial_billing.payout_mail (
  request_id uuid primary key references commercial_billing.payout_requests,
  job text unique check(job ~ '^[0-9a-f]{64}$')
);
create index payout_mail_unsent on commercial_billing.payout_mail(request_id) where job is null;

create function commercial_billing.bind_payout_transfer() returns trigger
language plpgsql security definer set search_path='' as $$
declare r commercial_billing.payout_requests;
begin
  if new.withdrawal_ref ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    select * into r from commercial_billing.payout_requests where id=new.withdrawal_ref::uuid;
    if found and (new.case_id<>r.case_id or not exists(select from commercial_billing.payout_decisions d
        where d.request_id=r.id and d.outcome='approved')) then raise insufficient_privilege; end if;
    if found then new.withdrawal_ref:=r.id::text; end if;
  end if;
  return new;
end$$;
create trigger bind_payout_transfer before insert on commercial_billing.withdrawal_transfer_links
for each row execute function commercial_billing.bind_payout_transfer();

-- Outstanding reservations and final debits each consume the allocation once.
create function commercial_billing.available_payout_settlements(member uuid)
returns table(id uuid,available bigint) language sql stable set search_path='' as $$
  select s.id, s.credits-coalesce((
    select sum(a.credits) from commercial_billing.payout_allocations a
    left join commercial_billing.payout_decisions d on d.request_id=a.request_id
    where a.settlement_id=s.id and d.outcome is distinct from 'declined'
  ),0)::bigint
  from commercial_billing.payout_settlements s
  where s.member_id=member and not s.blocked
$$;

create function commercial_billing.current_payout_case(member uuid)
returns uuid language sql stable set search_path='' as $$
  select c.id from commercial_billing.withdrawal_manual_cases c
  join commercial_billing.withdrawal_manual_decisions d on d.case_id=c.id and d.outcome='verified'
  join commercial_billing.withdrawal_evidence e on e.case_id=c.id and e.bank_details is not null
  join commercial_billing.withdrawal_identities i on i.id=d.identity_id and i.member_id=c.member_id
  join commercial_billing.withdrawal_destinations dest on dest.id=c.destination
      and dest.member_id=c.member_id and dest.identity_revision=i.revision
  join public.profiles p on p.id=c.member_id and p.disabled_at is null
  where c.member_id=member and not e.hold
    and c.id=(select newer.id from commercial_billing.withdrawal_manual_cases newer
      join commercial_billing.withdrawal_evidence ne on ne.case_id=newer.id
      where newer.member_id=member and ne.abandoned_at is null
      order by newer.created_at desc,newer.id desc limit 1)
    and not exists(select from commercial_billing.withdrawal_identities newer
      where newer.member_id=member and newer.revision>i.revision)
    and (select b.verified from commercial_billing.withdrawal_beneficiary_verifications b
      where b.destination=dest.id and b.identity_revision=i.revision order by b.created_at desc,b.id desc limit 1)
    and not exists(select from commercial_billing.recovery_cases h where h.member_id=member and h.state='OPEN')
$$;

create function private.payout_wallet() returns jsonb language plpgsql security definer set search_path='' as $$
declare member uuid:=auth.uid(); ticket uuid;
begin
  if member is null or private.active_member_session() is not true then raise insufficient_privilege; end if;
  ticket:=commercial_billing.current_payout_case(member);
  return jsonb_build_object(
    'caseId',ticket,'mask',(select mask from commercial_billing.withdrawal_manual_cases where id=ticket),
    'available',(select coalesce(sum(available),0) from commercial_billing.available_payout_settlements(member)),
    'requests',coalesce((select jsonb_agg(to_jsonb(h) order by h.created_at desc,h.id desc) from (
      select r.id,r.credits,r.created_at,c.mask,coalesce(d.outcome,'pending') status
      from commercial_billing.withdrawal_manual_cases c join commercial_billing.payout_requests r on r.case_id=c.id
      left join commercial_billing.payout_decisions d on d.request_id=r.id
      where c.member_id=member order by r.created_at desc,r.id desc limit 50) h),'[]'::jsonb));
end$$;

create function private.submit_payout(request_id uuid, verified_case uuid, amount bigint)
returns void language plpgsql security definer set search_path='' as $$
declare member uuid:=auth.uid(); prior commercial_billing.payout_requests; left_to_hold bigint:=amount; lot record; portion bigint;
begin
  if member is null or private.active_member_session() is not true then raise insufficient_privilege; end if;
  if request_id is null or verified_case is null or (amount between 1 and 1000000000) is not true then raise invalid_parameter_value; end if;
  perform 1 from commercial_billing.accounts where member_id=member for update;
  if not found then raise insufficient_privilege; end if;
  select r.* into prior from commercial_billing.payout_requests r join commercial_billing.withdrawal_manual_cases c on c.id=r.case_id
    where r.id=request_id and c.member_id=member;
  if found then
    if (prior.case_id,prior.credits)=(verified_case,amount) then return; end if;
    raise invalid_parameter_value;
  end if;
  if commercial_billing.current_payout_case(member) is distinct from verified_case then raise insufficient_privilege; end if;
  perform 1 from commercial_billing.payout_settlements where member_id=member order by id for update;
  insert into commercial_billing.payout_requests(id,case_id,credits) values(request_id,verified_case,amount);
  for lot in select * from commercial_billing.available_payout_settlements(member) where available>0 order by id loop
    portion:=least(left_to_hold,lot.available);
    insert into commercial_billing.payout_allocations values(request_id,lot.id,portion);
    left_to_hold:=left_to_hold-portion;
    exit when left_to_hold=0;
  end loop;
  if left_to_hold>0 then raise exception 'Insufficient withdrawable credits' using errcode='22003'; end if;
  insert into commercial_billing.payout_mail(request_id) values(request_id);
end$$;

create function private.review_payout(requested uuid, decision text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.withdrawal_review_actor(); c commercial_billing.withdrawal_manual_cases; prior text;
begin
  if decision is null or decision not in ('approved','declined') then raise invalid_parameter_value; end if;
  select mc.* into c from commercial_billing.payout_requests r join commercial_billing.withdrawal_manual_cases mc on mc.id=r.case_id
    where r.id=requested and mc.reviewer=actor and mc.member_id<>actor;
  if not found then raise insufficient_privilege; end if;
  perform 1 from commercial_billing.accounts where member_id=c.member_id for update;
  select outcome into prior from commercial_billing.payout_decisions where request_id=requested;
  if found then
    if prior=decision then return; end if;
    raise exception 'Decision already recorded' using errcode='55000';
  end if;
  if decision='approved' then
    perform 1 from commercial_billing.withdrawal_evidence where case_id=c.id for share;
    perform 1 from commercial_billing.payout_settlements s join commercial_billing.payout_allocations a on a.settlement_id=s.id
      where a.request_id=requested order by s.id for share of s;
    if commercial_billing.current_payout_case(c.member_id) is distinct from c.id or exists(
      select from commercial_billing.payout_allocations a join commercial_billing.payout_settlements s on s.id=a.settlement_id
      where a.request_id=requested and s.blocked) then raise exception 'Funds or verification on hold' using errcode='55000'; end if;
  end if;
  insert into commercial_billing.payout_decisions(request_id,reviewer,outcome) values(requested,actor,decision);
end$$;

create function private.payout_review_items(ticket uuid)
returns table(id uuid,case_id uuid,credits bigint,mask text,status text,created_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.withdrawal_review_actor();
begin
  return query select r.id,c.id,r.credits,c.mask,coalesce(d.outcome,'pending'),r.created_at
    from commercial_billing.withdrawal_manual_cases c join commercial_billing.payout_requests r on r.case_id=c.id
    left join commercial_billing.payout_decisions d on d.request_id=r.id
    where c.reviewer=actor and (ticket is null or c.id=ticket)
    order by (d.outcome is null) desc,r.created_at desc limit 100;
end$$;

-- Only an assigned MFA reviewer may retrieve a verified bank destination for an approved, unlinked payout.
create function private.approved_payout_bank(requested uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.withdrawal_review_actor(); c commercial_billing.withdrawal_manual_cases; details bytea; k text;
begin
  select mc.* into c from commercial_billing.payout_requests r join commercial_billing.withdrawal_manual_cases mc on mc.id=r.case_id
    join commercial_billing.payout_decisions d on d.request_id=r.id and d.outcome='approved'
    where r.id=requested and mc.reviewer=actor;
  if not found or commercial_billing.current_payout_case(c.member_id) is distinct from c.id then raise insufficient_privilege; end if;
  if exists(select from commercial_billing.withdrawal_transfer_links where withdrawal_ref=requested::text)
    or exists(select from commercial_billing.payout_allocations a join commercial_billing.payout_settlements s on s.id=a.settlement_id
      where a.request_id=requested and s.blocked) then raise insufficient_privilege; end if;
  select bank_details into strict details from commercial_billing.withdrawal_evidence where case_id=c.id;
  select decrypted_secret into strict k from vault.decrypted_secrets where name='withdrawal-evidence-v1';
  insert into commercial_billing.withdrawal_evidence_access(case_id,reviewer,item) values(c.id,actor,'bank');
  return extensions.pgp_sym_decrypt(details,k)::jsonb;
end$$;

create function public.docked_payout_mail(p_request uuid,p_job text) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  if p_request is null and p_job is null then
    select jsonb_build_object('id',r.id,'caseId',r.case_id,'credits',r.credits) into result
      from commercial_billing.payout_mail m join commercial_billing.payout_requests r on r.id=m.request_id
      where m.job is null order by r.created_at,r.id limit 1;
    return result;
  end if;
  if p_request is null or (p_job ~ '^[a-f0-9]{64}$') is not true then raise invalid_parameter_value; end if;
  update commercial_billing.payout_mail set job=p_job where request_id=p_request and (job is null or job=p_job);
  return to_jsonb(found);
end$$;

do $$
declare t regclass; f regprocedure; g name;
begin
  foreach t in array array['commercial_billing.payout_settlements'::regclass,'commercial_billing.payout_requests'::regclass,
    'commercial_billing.payout_allocations'::regclass,'commercial_billing.payout_decisions'::regclass,'commercial_billing.payout_mail'::regclass] loop
    execute format('alter table %s enable row level security',t);
    execute format('revoke all on %s from public',t);
    for g in select distinct r.rolname from pg_class c cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid=a.grantee
      where c.oid=t and a.grantee<>c.relowner loop execute format('revoke all on %s from %I',t,g); end loop;
    if t in ('commercial_billing.payout_requests'::regclass,'commercial_billing.payout_allocations'::regclass,'commercial_billing.payout_decisions'::regclass) then
      execute format('create trigger immutable_payout before update or delete on %s for each row execute function commercial_billing.immutable()',t);
    end if;
  end loop;
  foreach f in array array['commercial_billing.available_payout_settlements(uuid)'::regprocedure,'commercial_billing.current_payout_case(uuid)'::regprocedure,
    'private.payout_wallet()'::regprocedure,'private.submit_payout(uuid,uuid,bigint)'::regprocedure,'private.review_payout(uuid,text)'::regprocedure,
    'private.payout_review_items(uuid)'::regprocedure,'private.approved_payout_bank(uuid)'::regprocedure,'public.docked_payout_mail(uuid,text)'::regprocedure,
    'commercial_billing.bind_payout_transfer()'::regprocedure,'commercial_billing.protect_payout_settlement()'::regprocedure] loop
    execute format('revoke all on function %s from public',f);
    for g in select distinct r.rolname from pg_proc p cross join lateral aclexplode(p.proacl) a join pg_roles r on r.oid=a.grantee
      where p.oid=f and a.grantee<>p.proowner loop execute format('revoke all on function %s from %I',f,g); end loop;
  end loop;
end$$;
grant execute on function private.payout_wallet(),private.submit_payout(uuid,uuid,bigint),private.review_payout(uuid,text),
  private.payout_review_items(uuid),private.approved_payout_bank(uuid) to docked_app;
grant execute on function public.docked_payout_mail(uuid,text) to service_role;

-- Keep the existing auth and case-notice schedule, also wake it for payout mail.
do $wakeup$
declare tick regprocedure:=to_regprocedure('private.docked_mail_tick()'); definition text;
  marker constant text:='and not exists(select 1 from commercial_billing.withdrawal_evidence where notice_job is null)';
begin
  if tick is null then return; end if;
  definition:=pg_get_functiondef(tick);
  if strpos(definition,marker)=0 then raise exception 'Review the changed mail scheduler before extending it'; end if;
  execute replace(definition,marker,marker || ' and not exists(select 1 from commercial_billing.payout_mail where job is null)');
end $wakeup$;
