set local lock_timeout='2s';

create table commercial_billing.withdrawal_intake_control (
  singleton boolean primary key default true check(singleton),
  accepting boolean not null default false,
  pending_days integer not null default 7 check(pending_days between 1 and 365)
);
insert into commercial_billing.withdrawal_intake_control default values;
create table commercial_billing.withdrawal_evidence (
  case_id uuid primary key references commercial_billing.withdrawal_manual_cases,
  identity_image bytea, bank_image bytea, bank_details bytea,
  expires_at timestamptz not null, hold boolean not null default false,
  notice_job text check (notice_job ~ '^[0-9a-f]{64}$'),
  notice_version text not null default 'withdrawal-evidence-v1',
  check ((identity_image is null) = (bank_image is null))
);
create index withdrawal_evidence_expiry on commercial_billing.withdrawal_evidence(expires_at) where identity_image is not null;
create index withdrawal_evidence_unsent on commercial_billing.withdrawal_evidence(case_id) where notice_job is null;
create table commercial_billing.withdrawal_evidence_access (
  case_id uuid not null references commercial_billing.withdrawal_manual_cases,
  reviewer uuid not null, item text not null check (item in ('identity','bank')),
  viewed_at timestamptz not null default clock_timestamp()
);
create index withdrawal_access_case on commercial_billing.withdrawal_evidence_access(case_id,reviewer,item);
create trigger withdrawal_access_immutable before update or delete on commercial_billing.withdrawal_evidence_access
  for each row execute function commercial_billing.immutable();
-- Vault generates and retains the key inside this project's database.
do $$begin
  if not exists(select from vault.secrets where name='withdrawal-evidence-v1') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'withdrawal-evidence-v1','Private withdrawal evidence');
  end if;
end$$;
create function private.withdrawal_intake_status() returns jsonb language plpgsql security definer set search_path='' as $$
declare member uuid := auth.uid(); result jsonb;
begin
  if private.active_member_session() is not true or member is null then raise insufficient_privilege; end if;
  select jsonb_build_object('caseId',c.id,'state',coalesce(d.outcome,case when e.expires_at<=clock_timestamp() then 'expired' else 'pending' end))
    into result from commercial_billing.withdrawal_manual_cases c join commercial_billing.withdrawal_evidence e on e.case_id=c.id
    left join commercial_billing.withdrawal_manual_decisions d on d.case_id=c.id where c.member_id=member order by c.created_at desc,c.id desc limit 1;
  return (select jsonb_build_object('accepting',accepting,'days',pending_days,'submission',result)
    from commercial_billing.withdrawal_intake_control where singleton);
end$$;
create function private.submit_withdrawal_evidence(ticket uuid, holder text, bsb text, acct text, photo bytea, proof bytea)
returns uuid language plpgsql security definer set search_path='' as $$
declare member uuid := auth.uid(); assigned uuid; existing uuid; rev integer; k text; days integer;
  bank bytea; dest uuid := gen_random_uuid();
begin
  if private.active_member_session() is not true or member is null then raise insufficient_privilege; end if;
  select pending_days into days from commercial_billing.withdrawal_intake_control where singleton and accepting for share;
  if not found then raise exception 'Intake closed' using errcode='55000'; end if;
  if ticket is null or (length(btrim(holder)) between 2 and 120 and bsb ~ '^[0-9]{6}$' and acct ~ '^[0-9]{5,10}$'
    and octet_length(photo) between 16 and 1650000 and octet_length(proof) between 16 and 1650000
    and substring(photo for 3)=decode('ffd8ff','hex') and substring(proof for 3)=decode('ffd8ff','hex')) is not true then
    raise invalid_parameter_value;
  end if;
  insert into commercial_billing.accounts(member_id) values(member) on conflict do nothing;
  perform 1 from commercial_billing.accounts where member_id=member for update;
  select c.id into existing from commercial_billing.withdrawal_manual_cases c where c.id=ticket and c.member_id=member;
  if found then return existing; end if;
  select c.id into existing from commercial_billing.withdrawal_manual_cases c join commercial_billing.withdrawal_evidence e on e.case_id=c.id
    where c.member_id=member and e.expires_at>clock_timestamp() and not exists(select from commercial_billing.withdrawal_manual_decisions d where d.case_id=c.id)
    order by c.created_at desc limit 1;
  if found then return existing; end if;
  select r.reviewer into assigned from commercial_billing.withdrawal_manual_reviewers r join public.profiles p on p.id=r.reviewer
    where r.reviewer<>member and p.disabled_at is null order by r.granted_at,r.reviewer limit 1 for share of r;
  if not found then raise exception 'No assigned reviewer available' using errcode='55000'; end if;
  select decrypted_secret into strict k from vault.decrypted_secrets where name='withdrawal-evidence-v1';
  select coalesce(max(i.revision),0) into rev from commercial_billing.withdrawal_identities i where i.member_id=member;
  bank := extensions.pgp_sym_encrypt(jsonb_build_object('holder',btrim(holder),'bsb',bsb,'account',acct,'member',member,'destination',dest)::text,k,'cipher-algo=aes256,compress-algo=0');
  insert into commercial_billing.withdrawal_manual_cases(id,member_id,reviewer,base_revision,identity_file,beneficiary_file,legal_name_hash,destination,ciphertext_hash,mask)
    values(ticket,member,assigned,rev,gen_random_uuid(),gen_random_uuid(),encode(extensions.hmac(upper(btrim(holder)),k,'sha256'),'hex'),dest,
      encode(sha256(bank),'hex'),'****'||right(acct,4));
  insert into commercial_billing.withdrawal_evidence(case_id,identity_image,bank_image,bank_details,expires_at)
    values(ticket,extensions.pgp_sym_encrypt_bytea(photo,k,'cipher-algo=aes256,compress-algo=0'),
    extensions.pgp_sym_encrypt_bytea(proof,k,'cipher-algo=aes256,compress-algo=0'),bank,clock_timestamp()+make_interval(days=>days));
  return ticket;
end$$;
create function private.open_withdrawal_evidence(ticket uuid, kind text)
returns table(image bytea, holder text, bsb text, account_number text) language plpgsql security definer set search_path='' as $$
declare actor uuid := private.withdrawal_review_actor(); e commercial_billing.withdrawal_evidence%rowtype; k text; b jsonb;
begin
  if kind is null or kind not in ('identity','bank') then raise invalid_parameter_value; end if;
  select f.* into e from commercial_billing.withdrawal_evidence f join commercial_billing.withdrawal_manual_cases c on c.id=f.case_id
    where c.id=ticket and c.reviewer=actor and f.expires_at>clock_timestamp() and f.identity_image is not null
    and not exists(select from commercial_billing.withdrawal_manual_decisions d where d.case_id=ticket) for share of f;
  if not found then raise insufficient_privilege; end if;
  select decrypted_secret into strict k from vault.decrypted_secrets where name='withdrawal-evidence-v1';
  b := extensions.pgp_sym_decrypt(e.bank_details,k)::jsonb;
  insert into commercial_billing.withdrawal_evidence_access(case_id,reviewer,item) values(ticket,actor,kind);
  return query select extensions.pgp_sym_decrypt_bytea(case kind when 'identity' then e.identity_image else e.bank_image end,k),
    b->>'holder',case when kind='bank' then b->>'bsb' end,case when kind='bank' then b->>'account' end;
end$$;
create function commercial_billing.finish_withdrawal_evidence() returns trigger language plpgsql security definer set search_path='' as $$
declare e commercial_billing.withdrawal_evidence%rowtype;
begin
  select * into e from commercial_billing.withdrawal_evidence where case_id=new.case_id for update;
  if not found then return new; end if;
  if e.expires_at<=clock_timestamp() or e.identity_image is null then raise exception 'Evidence expired' using errcode='55000'; end if;
  if not exists(select from commercial_billing.withdrawal_evidence_access where case_id=new.case_id and reviewer=new.reviewer and item='identity')
    or (new.outcome<>'identity_declined' and not exists(select from commercial_billing.withdrawal_evidence_access where case_id=new.case_id and reviewer=new.reviewer and item='bank')) then
    raise exception 'Open the evidence before deciding' using errcode='55000';
  end if;
  if not e.hold then
    update commercial_billing.withdrawal_evidence set identity_image=null,bank_image=null,
      bank_details=case when new.outcome='verified' then bank_details end where case_id=new.case_id;
  end if;
  return new;
end$$;
create trigger finish_withdrawal_evidence before insert on commercial_billing.withdrawal_manual_decisions
  for each row execute function commercial_billing.finish_withdrawal_evidence();
create function commercial_billing.purge_withdrawal_evidence() returns void language sql security definer set search_path='' as $$
  update commercial_billing.withdrawal_evidence e set identity_image=null,bank_image=null,
    bank_details=case when exists(select from commercial_billing.withdrawal_manual_decisions d where d.case_id=e.case_id and d.outcome='verified') then bank_details end
    where not e.hold and e.identity_image is not null and (e.expires_at<=clock_timestamp() or exists(select from commercial_billing.withdrawal_manual_decisions d where d.case_id=e.case_id));
$$;
create function private.withdrawal_review_items(ticket uuid)
returns table(case_id uuid, identity_file uuid, beneficiary_file uuid, mask text, opened_at timestamptz, uploaded boolean)
language plpgsql security definer set search_path='' as $$
declare actor uuid := private.withdrawal_review_actor();
begin
  return query select c.id,c.identity_file,c.beneficiary_file,c.mask,c.created_at,e.case_id is not null
    from commercial_billing.withdrawal_manual_cases c left join commercial_billing.withdrawal_evidence e on e.case_id=c.id
    where c.reviewer=actor and (ticket is null or c.id=ticket)
    and (e.case_id is null or (e.expires_at>clock_timestamp() and e.identity_image is not null))
    and not exists(select from commercial_billing.withdrawal_manual_decisions d where d.case_id=c.id)
    and c.base_revision=coalesce((select max(i.revision) from commercial_billing.withdrawal_identities i where i.member_id=c.member_id),0)
    order by c.created_at,c.id limit 100;
end$$;
-- An email contains only a case reference. Concurrent drains use the existing
-- mail queue's stable job ID and fingerprint, including after an interrupted enqueue.
create function public.docked_withdrawal_mail(p_case uuid, p_job text) returns uuid language plpgsql security definer set search_path='' as $$
begin
  if p_case is null and p_job is null then
    return (select e.case_id from commercial_billing.withdrawal_evidence e join commercial_billing.withdrawal_manual_cases c on c.id=e.case_id
      where e.notice_job is null
      order by c.created_at,c.id limit 1);
  end if;
  if p_job is null or p_job !~ '^[a-f0-9]{64}$' or p_case is null then raise invalid_parameter_value; end if;
  update commercial_billing.withdrawal_evidence set notice_job=p_job where case_id=p_case and (notice_job is null or notice_job=p_job);
  if not found then return null; end if;
  return p_case;
end$$;

create or replace function private.withdrawal_review_queue()
returns table(case_id uuid, identity_file uuid, beneficiary_file uuid, mask text, opened_at timestamptz)
language sql security definer set search_path='' as $$
  select r.case_id,r.identity_file,r.beneficiary_file,r.mask,r.opened_at from private.withdrawal_review_items(null) r;
$$;

do $$declare t regclass; f regprocedure; grantee_name name;
begin
  foreach t in array array['commercial_billing.withdrawal_intake_control'::regclass,'commercial_billing.withdrawal_evidence'::regclass,
    'commercial_billing.withdrawal_evidence_access'::regclass] loop
    execute format('alter table %s enable row level security',t);
    execute format('revoke all on %s from public',t);
    for grantee_name in select distinct r.rolname from pg_class c cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid=a.grantee
      where c.oid=t and a.grantee<>c.relowner loop execute format('revoke all on %s from %I',t,grantee_name); end loop;
  end loop;
  foreach f in array array['private.withdrawal_intake_status()'::regprocedure,'private.submit_withdrawal_evidence(uuid,text,text,text,bytea,bytea)'::regprocedure,
    'private.open_withdrawal_evidence(uuid,text)'::regprocedure,'commercial_billing.finish_withdrawal_evidence()'::regprocedure,
    'commercial_billing.purge_withdrawal_evidence()'::regprocedure,'private.withdrawal_review_items(uuid)'::regprocedure,'public.docked_withdrawal_mail(uuid,text)'::regprocedure] loop
    execute format('revoke all on function %s from public',f);
    for grantee_name in select distinct r.rolname from pg_proc p cross join lateral aclexplode(p.proacl) a join pg_roles r on r.oid=a.grantee
      where p.oid=f and a.grantee<>p.proowner loop execute format('revoke all on function %s from %I',f,grantee_name); end loop;
  end loop;
end$$;
grant execute on function private.withdrawal_intake_status(),private.submit_withdrawal_evidence(uuid,text,text,text,bytea,bytea),
  private.open_withdrawal_evidence(uuid,text),private.withdrawal_review_items(uuid) to docked_app;
grant execute on function public.docked_withdrawal_mail(uuid,text) to service_role;
select cron.schedule('withdrawal-evidence-cleanup','17 * * * *','select commercial_billing.purge_withdrawal_evidence()');
