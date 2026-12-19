-- Support intake binds a member, a protected evidence file and an encrypted
-- destination before the reviewer sees the case. The reviewer cannot create
-- their own assignment or change the destination.
set local lock_timeout = '2s';

create table commercial_billing.withdrawal_manual_reviewers (
  reviewer uuid primary key references public.profiles(id) on delete cascade,
  granted_at timestamptz not null default clock_timestamp()
);
create table commercial_billing.withdrawal_manual_cases (
  id uuid primary key,
  member_id uuid not null references commercial_billing.accounts(member_id),
  reviewer uuid not null check (reviewer <> member_id),
  base_revision integer not null check (base_revision >= 0),
  identity_file uuid not null,
  beneficiary_file uuid not null,
  legal_name_hash text not null check (legal_name_hash ~ '^[0-9a-f]{64}$'),
  destination uuid not null unique,
  ciphertext_hash text not null check (ciphertext_hash ~ '^[0-9a-f]{64}$'),
  mask text not null check (mask ~ '^[*]{4}[0-9]{4}$'),
  created_at timestamptz not null default clock_timestamp()
);
create index withdrawal_manual_queue on commercial_billing.withdrawal_manual_cases(reviewer, created_at desc);
create index withdrawal_manual_member on commercial_billing.withdrawal_manual_cases(member_id, base_revision);
create table commercial_billing.withdrawal_manual_decisions (
  case_id uuid primary key references commercial_billing.withdrawal_manual_cases(id),
  reviewer uuid not null,
  outcome text not null check (outcome in ('verified','identity_declined','bank_declined')),
  identity_id uuid not null unique references commercial_billing.withdrawal_identities(id),
  decided_at timestamptz not null default clock_timestamp()
);

do $$
declare t regclass; grantee_name name;
begin
  foreach t in array array['commercial_billing.withdrawal_manual_reviewers'::regclass,
    'commercial_billing.withdrawal_manual_cases'::regclass,'commercial_billing.withdrawal_manual_decisions'::regclass] loop
    execute format('alter table %s enable row level security', t);
    execute format('revoke all on %s from public', t);
    for grantee_name in select distinct r.rolname from pg_class c cross join lateral aclexplode(c.relacl) a
      join pg_roles r on r.oid=a.grantee where c.oid=t and a.grantee<>c.relowner loop
      execute format('revoke all on %s from %I',t,grantee_name);
    end loop;
    if t <> 'commercial_billing.withdrawal_manual_reviewers'::regclass then
      execute format('create trigger immutable_manual_review before update or delete on %s for each row
        execute function commercial_billing.immutable()',t);
    end if;
  end loop;
end $$;

create function private.withdrawal_review_actor() returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
  if (auth.jwt()->>'aal') is distinct from 'aal2' or private.active_member_session() is not true then
    raise exception 'Reviewer access required' using errcode='42501';
  end if;
  perform 1 from commercial_billing.withdrawal_manual_reviewers where reviewer=actor for share;
  if not found then raise exception 'Reviewer access required' using errcode='42501'; end if;
  return actor;
end $$;

create function private.withdrawal_review_queue()
returns table(case_id uuid, identity_file uuid, beneficiary_file uuid, mask text, opened_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare actor uuid := private.withdrawal_review_actor();
begin
  return query select c.id,c.identity_file,c.beneficiary_file,c.mask,c.created_at
  from commercial_billing.withdrawal_manual_cases c
  where c.reviewer=actor and not exists(select 1 from commercial_billing.withdrawal_manual_decisions d where d.case_id=c.id)
    and c.base_revision=coalesce((select max(i.revision) from commercial_billing.withdrawal_identities i where i.member_id=c.member_id),0)
  order by c.created_at,c.id limit 100;
end $$;

create function private.decide_withdrawal_review(requested_case uuid, decision text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid := private.withdrawal_review_actor();
  c commercial_billing.withdrawal_manual_cases%rowtype;
  previous text; revision integer; identity_id uuid; identity_ok boolean; evidence jsonb;
  checked_at timestamptz := clock_timestamp(); env text;
begin
  if decision is null or decision not in ('verified','identity_declined','bank_declined') then
    raise exception 'Invalid review decision' using errcode='22023';
  end if;
  select * into c from commercial_billing.withdrawal_manual_cases where id=requested_case and reviewer=actor;
  if not found then raise exception 'Review unavailable' using errcode='42501'; end if;
  perform 1 from commercial_billing.accounts where member_id=c.member_id for update;
  select d.outcome into previous from commercial_billing.withdrawal_manual_decisions d where d.case_id=c.id;
  if found then
    if previous=decision then return; end if;
    raise exception 'Case already decided' using errcode='55000';
  end if;
  if not exists(select 1 from public.profiles where id=c.member_id and disabled_at is null) then
    raise exception 'Member unavailable' using errcode='55000';
  end if;
  select coalesce(max(i.revision),0)+1 into revision from commercial_billing.withdrawal_identities i where i.member_id=c.member_id;
  if c.base_revision<>revision-1 then raise exception 'Review superseded' using errcode='55000'; end if;
  select case environment when 'commercial' then 'production' when 'acceptance' then 'acceptance' end into strict env
    from commercial_billing.control where id;
  identity_ok := decision <> 'identity_declined';
  evidence := jsonb_build_object('provider','docked-manual','providerEnvironment',env,
    'providerApplicantId',c.member_id,'providerReviewId',c.id,'providerReviewedAt',checked_at,'checkedAt',checked_at,
    'status',case when identity_ok then 'approved' else 'rejected' end,'evidenceReference',c.identity_file);
  if identity_ok then
    evidence := evidence || jsonb_build_object('adult',true,'country','AU','legalNameHash',c.legal_name_hash);
  end if;
  insert into commercial_billing.withdrawal_identities(member_id,revision,fingerprint,evidence)
    values(c.member_id,revision,encode(sha256(convert_to(evidence::text,'UTF8')),'hex'),evidence) returning id into identity_id;
  if identity_ok then
    insert into commercial_billing.withdrawal_destinations(id,member_id,identity_revision,ciphertext_hash,mask)
      values(c.destination,c.member_id,revision,c.ciphertext_hash,c.mask);
    insert into commercial_billing.withdrawal_beneficiary_verifications(destination,identity_revision,verified,reviewer,evidence_reference,reason)
      values(c.destination,revision,decision='verified',actor,c.beneficiary_file::text,
        case when decision='verified' then 'Reviewer confirmed account ownership and name match' else 'Reviewer declined account ownership or name match' end);
  end if;
  insert into commercial_billing.withdrawal_manual_decisions(case_id,reviewer,outcome,identity_id)
    values(c.id,actor,decision,identity_id);
end $$;

-- Remove any platform-specific default routine ACLs as well as PostgreSQL PUBLIC EXECUTE.
do $$
declare f regprocedure; grantee_name name;
begin
  foreach f in array array['private.withdrawal_review_actor()'::regprocedure,'private.withdrawal_review_queue()'::regprocedure,
    'private.decide_withdrawal_review(uuid,text)'::regprocedure] loop
    execute format('revoke all on function %s from public',f);
    for grantee_name in select distinct r.rolname from pg_proc p cross join lateral aclexplode(p.proacl) a
      join pg_roles r on r.oid=a.grantee where p.oid=f and a.grantee<>p.proowner loop
      execute format('revoke all on function %s from %I',f,grantee_name);
    end loop;
  end loop;
end $$;
grant execute on function private.withdrawal_review_queue(),private.decide_withdrawal_review(uuid,text) to docked_app;
