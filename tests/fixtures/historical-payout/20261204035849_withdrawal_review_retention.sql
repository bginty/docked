set local lock_timeout='3s';

alter table commercial_billing.withdrawal_evidence add column abandoned_at timestamptz;
alter table commercial_billing.withdrawal_evidence alter column notice_version set default 'withdrawal-evidence-v2';
-- These are complete, atomic submissions. Never revive already purged images.
update commercial_billing.withdrawal_evidence e set expires_at='infinity'
where e.identity_image is not null and not exists(select from commercial_billing.withdrawal_manual_decisions d where d.case_id=e.case_id);

create table commercial_billing.withdrawal_review_checks (
  case_id uuid primary key references commercial_billing.withdrawal_manual_cases,
  outcome text not null check(outcome in ('verified','identity_declined','bank_declined')),
  id_kind text not null check(id_kind in ('licence','passport','proof_of_age','other_photo_id','unreadable')),
  bank_kind text not null check(bank_kind in ('account_confirmation','statement','other_bank_proof','unreadable','not_checked')),
  matched text[] not null,
  check(matched <@ array['name','adult','residency','bank_holder','bank_numbers']::text[]),
  check(id_kind<>'unreadable' or not (matched && array['name','adult'])),
  check(outcome='identity_declined' or bank_kind<>'not_checked'),
  check(bank_kind not in ('unreadable','not_checked') or not (matched && array['bank_holder','bank_numbers'])),
  check((outcome<>'identity_declined')=(matched @> array['name','adult','residency'])),
  check(outcome='identity_declined' or (outcome='verified')=(matched @> array['bank_holder','bank_numbers']))
);
create table commercial_billing.withdrawal_case_holds (
  seq bigint generated always as identity primary key, case_id uuid not null references commercial_billing.withdrawal_manual_cases,
  actor uuid not null, reason text not null check(reason in ('dispute','fraud','legal')), is_active boolean not null, recorded_at timestamptz not null default clock_timestamp()
);
create index withdrawal_holds_case on commercial_billing.withdrawal_case_holds(case_id,seq desc);
-- Preserve preexisting holds that had no category, if upgrading an existing case.
insert into commercial_billing.withdrawal_case_holds(case_id,actor,reason,is_active)
  select e.case_id,c.reviewer,'legal',true from commercial_billing.withdrawal_evidence e join commercial_billing.withdrawal_manual_cases c on c.id=e.case_id where e.hold;
create table commercial_billing.withdrawal_transfer_links (
  case_id uuid not null references commercial_billing.withdrawal_manual_decisions,
  withdrawal_ref text primary key check(withdrawal_ref ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{2,79}$'),
  bank_ref text not null unique check(bank_ref ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{2,79}$'),
  actor uuid not null, recorded_at timestamptz not null default clock_timestamp()
);

create or replace function private.submit_withdrawal_evidence(ticket uuid, holder text, bsb text, acct text, photo bytea, proof bytea)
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
    where c.member_id=member and e.abandoned_at is null and e.expires_at>clock_timestamp() and not exists(select from commercial_billing.withdrawal_manual_decisions d where d.case_id=c.id)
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
    extensions.pgp_sym_encrypt_bytea(proof,k,'cipher-algo=aes256,compress-algo=0'),bank,'infinity'::timestamptz);
  return ticket;
end$$;
create or replace function private.withdrawal_intake_status() returns jsonb language plpgsql security definer set search_path='' as $$
declare member uuid := auth.uid(); result jsonb;
begin
  if private.active_member_session() is not true or member is null then raise insufficient_privilege; end if;
  select jsonb_build_object('caseId',c.id,'state',coalesce(d.outcome,case when e.abandoned_at is not null then 'withdrawn' when e.expires_at<=clock_timestamp() then 'expired' else 'pending' end))
    into result from commercial_billing.withdrawal_manual_cases c join commercial_billing.withdrawal_evidence e on e.case_id=c.id
    left join commercial_billing.withdrawal_manual_decisions d on d.case_id=c.id where c.member_id=member order by c.created_at desc,c.id desc limit 1;
  return (select jsonb_build_object('accepting',accepting,'days',pending_days,'submission',result)
    from commercial_billing.withdrawal_intake_control where singleton);
end$$;
create or replace function private.open_withdrawal_evidence(ticket uuid, kind text)
returns table(image bytea, holder text, bsb text, account_number text) language plpgsql security definer set search_path='' as $$
declare actor uuid := private.withdrawal_review_actor(); e commercial_billing.withdrawal_evidence%rowtype; k text; b jsonb;
begin
  if kind is null or kind not in ('identity','bank') then raise invalid_parameter_value; end if;
  select f.* into e from commercial_billing.withdrawal_evidence f join commercial_billing.withdrawal_manual_cases c on c.id=f.case_id
    where c.id=ticket and c.reviewer=actor and f.identity_image is not null
    and (f.hold or (f.abandoned_at is null and f.expires_at>clock_timestamp() and not exists(select from commercial_billing.withdrawal_manual_decisions d where d.case_id=ticket))) for share of f;
  if not found then raise insufficient_privilege; end if;
  select decrypted_secret into strict k from vault.decrypted_secrets where name='withdrawal-evidence-v1';
  b := extensions.pgp_sym_decrypt(e.bank_details,k)::jsonb;
  insert into commercial_billing.withdrawal_evidence_access(case_id,reviewer,item) values(ticket,actor,kind);
  return query select extensions.pgp_sym_decrypt_bytea(case kind when 'identity' then e.identity_image else e.bank_image end,k),
    b->>'holder',case when kind='bank' then b->>'bsb' end,case when kind='bank' then b->>'account' end;
end$$;
create or replace function commercial_billing.finish_withdrawal_evidence() returns trigger language plpgsql security definer set search_path='' as $$
declare e commercial_billing.withdrawal_evidence%rowtype;
begin
  select * into e from commercial_billing.withdrawal_evidence where case_id=new.case_id for update;
  if not found then return new; end if;
  if not exists(select from commercial_billing.withdrawal_review_checks k where k.case_id=new.case_id and k.outcome=new.outcome) then raise exception 'Document checks required' using errcode='55000'; end if;
  if e.abandoned_at is not null or e.expires_at<=clock_timestamp() or e.identity_image is null then raise exception 'Evidence expired' using errcode='55000'; end if;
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
create or replace function private.withdrawal_review_items(ticket uuid)
returns table(case_id uuid, identity_file uuid, beneficiary_file uuid, mask text, opened_at timestamptz, uploaded boolean)
language plpgsql security definer set search_path='' as $$
declare actor uuid := private.withdrawal_review_actor();
begin
  return query select c.id,c.identity_file,c.beneficiary_file,c.mask,c.created_at,e.case_id is not null
    from commercial_billing.withdrawal_manual_cases c left join commercial_billing.withdrawal_evidence e on e.case_id=c.id
    where c.reviewer=actor and (ticket is null or c.id=ticket)
    and (e.case_id is null or (e.abandoned_at is null and e.expires_at>clock_timestamp() and e.identity_image is not null))
    and not exists(select from commercial_billing.withdrawal_manual_decisions d where d.case_id=c.id)
    and c.base_revision=coalesce((select max(i.revision) from commercial_billing.withdrawal_identities i where i.member_id=c.member_id),0)
    order by c.created_at,c.id limit 100;
end$$;

create or replace function commercial_billing.purge_withdrawal_evidence() returns void language sql security definer set search_path='' as $$
  update commercial_billing.withdrawal_evidence e set identity_image=null,bank_image=null,
    bank_details=case when exists(select from commercial_billing.withdrawal_manual_decisions d where d.case_id=e.case_id and d.outcome='verified') then bank_details end
    where not e.hold and e.identity_image is not null and
      ((e.abandoned_at is not null and e.expires_at<=clock_timestamp()) or exists(select from commercial_billing.withdrawal_manual_decisions d where d.case_id=e.case_id));
$$;

create function private.abandon_withdrawal_review(ticket uuid) returns void language plpgsql security definer set search_path='' as $$
declare member uuid := auth.uid(); c commercial_billing.withdrawal_manual_cases%rowtype;
begin
  if private.active_member_session() is not true or member is null then raise insufficient_privilege; end if;
  select * into c from commercial_billing.withdrawal_manual_cases where id=ticket and member_id=member for update;
  if not found then raise insufficient_privilege; end if;
  if exists(select from commercial_billing.withdrawal_manual_decisions where case_id=ticket) then raise exception 'Review already decided' using errcode='55000'; end if;
  update commercial_billing.withdrawal_evidence set abandoned_at=clock_timestamp(),expires_at=clock_timestamp()+(select make_interval(days=>pending_days) from commercial_billing.withdrawal_intake_control where singleton)
    where case_id=ticket and abandoned_at is null and identity_image is not null;
end$$;

create function private.set_withdrawal_hold(ticket uuid, requested text) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.withdrawal_review_actor(); e commercial_billing.withdrawal_evidence%rowtype; category text; placing_now boolean; was_active boolean; any_active boolean;
begin
  if requested is null or requested not in ('dispute','fraud','legal','release_dispute','release_fraud','release_legal') then raise invalid_parameter_value; end if;
  category:=replace(requested,'release_',''); placing_now:=(requested=category);
  perform 1 from commercial_billing.withdrawal_manual_cases where id=ticket and reviewer=actor for update;
  if not found then raise insufficient_privilege; end if;
  select * into e from commercial_billing.withdrawal_evidence where case_id=ticket for update;
  if not found then raise insufficient_privilege; end if;
  select h.is_active into was_active from commercial_billing.withdrawal_case_holds h where h.case_id=ticket and h.reason=category order by seq desc limit 1;
  if coalesce(was_active,false)=placing_now then return; end if;
  if e.identity_image is null then raise exception 'Working images already removed' using errcode='55000'; end if;
  insert into commercial_billing.withdrawal_case_holds(case_id,actor,reason,is_active) values(ticket,actor,category,placing_now);
  select bool_or(last.is_active) into any_active from (select distinct on(h.reason) h.is_active from commercial_billing.withdrawal_case_holds h where h.case_id=ticket order by h.reason,h.seq desc) last;
  update commercial_billing.withdrawal_evidence set hold=any_active where case_id=ticket;
  if not any_active and (e.expires_at<=clock_timestamp() or exists(select from commercial_billing.withdrawal_manual_decisions where case_id=ticket)) then
    update commercial_billing.withdrawal_evidence set identity_image=null,bank_image=null,
      bank_details=case when exists(select from commercial_billing.withdrawal_manual_decisions where case_id=ticket and outcome='verified') then bank_details end where case_id=ticket;
  end if;
end$$;

create function private.record_withdrawal_checks(ticket uuid, decision text, id_kind text, bank_kind text, matches text[], disposition text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.withdrawal_review_actor(); prior commercial_billing.withdrawal_review_checks%rowtype; checked text[];
begin
  perform 1 from commercial_billing.withdrawal_manual_cases where id=ticket and reviewer=actor for update;
  if not found then raise insufficient_privilege; end if;
  if matches is null or array_position(matches,null) is not null or disposition is null or disposition not in ('normal','dispute','fraud','legal') then raise invalid_parameter_value; end if;
  select coalesce(array_agg(distinct m order by m),'{}') into checked from unnest(matches) as v(m);
  select * into prior from commercial_billing.withdrawal_review_checks where case_id=ticket;
  if found then
    if (prior.outcome,prior.id_kind,prior.bank_kind,prior.matched) is distinct from (decision,id_kind,bank_kind,checked) then raise exception 'Decision already recorded' using errcode='55000'; end if;
    return;
  end if;
  if not exists(select from commercial_billing.withdrawal_evidence where case_id=ticket and abandoned_at is null and identity_image is not null)
      or exists(select from commercial_billing.withdrawal_manual_decisions where case_id=ticket) then raise exception 'Case unavailable' using errcode='55000'; end if;
  if bank_kind<>'not_checked' and not exists(select from commercial_billing.withdrawal_evidence_access where case_id=ticket and reviewer=actor and item='bank') then raise exception 'Open bank evidence' using errcode='55000'; end if;
  if disposition<>'normal' then perform private.set_withdrawal_hold(ticket,disposition); end if;
  insert into commercial_billing.withdrawal_review_checks values(ticket,decision,id_kind,bank_kind,checked);
  perform private.decide_withdrawal_review(ticket,decision);
end$$;

create function private.link_withdrawal_transfer(ticket uuid, withdrawal_ref text, bank_ref text) returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.withdrawal_review_actor();
begin
  if not exists(select from commercial_billing.withdrawal_manual_decisions d where d.case_id=ticket and d.reviewer=actor and d.outcome='verified') then raise insufficient_privilege; end if;
  insert into commercial_billing.withdrawal_transfer_links values(ticket,withdrawal_ref,bank_ref,actor,clock_timestamp()) on conflict do nothing;
  if not exists(select from commercial_billing.withdrawal_transfer_links t where t.case_id=ticket and t.withdrawal_ref=$2 and t.bank_ref=$3) then raise exception 'Reference already linked' using errcode='55000'; end if;
end$$;

create function private.withdrawal_case_history(ticket uuid) returns table(case_id uuid,mask text,opened_at timestamptz,outcome text,held boolean,has_images boolean,abandoned boolean,checks jsonb,holds jsonb,transfers jsonb,decided_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare actor uuid:=private.withdrawal_review_actor();
begin
  return query select c.id,c.mask,c.created_at,d.outcome,e.hold,e.identity_image is not null,e.abandoned_at is not null,
    case when k.case_id is not null then jsonb_build_object('id',k.id_kind,'bank',k.bank_kind,'matched',k.matched) end,
    coalesce((select jsonb_agg(jsonb_build_object('reason',h.reason,'active',h.is_active,'at',h.recorded_at) order by h.seq desc) from commercial_billing.withdrawal_case_holds h where h.case_id=c.id),'[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('request',t.withdrawal_ref,'transfer',t.bank_ref) order by t.recorded_at) from commercial_billing.withdrawal_transfer_links t where t.case_id=c.id),'[]'::jsonb),d.decided_at
    from commercial_billing.withdrawal_manual_cases c join commercial_billing.withdrawal_evidence e on e.case_id=c.id
    left join commercial_billing.withdrawal_manual_decisions d on d.case_id=c.id left join commercial_billing.withdrawal_review_checks k on k.case_id=c.id
    where c.reviewer=actor and (ticket is null or ticket=c.id) and (ticket is not null or e.hold or e.abandoned_at is not null or d.case_id is not null)
    order by e.hold desc,c.created_at desc limit 100;
end$$;

do $$declare t regclass; f regprocedure; g name;
begin
  foreach t in array array['commercial_billing.withdrawal_review_checks'::regclass,'commercial_billing.withdrawal_case_holds'::regclass,'commercial_billing.withdrawal_transfer_links'::regclass] loop
    execute format('alter table %s enable row level security',t);
    execute format('revoke all on %s from public',t);
    for g in select distinct r.rolname from pg_class c cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid=a.grantee where c.oid=t and a.grantee<>c.relowner loop execute format('revoke all on %s from %I',t,g); end loop;
    execute format('create trigger immutable_case_record before update or delete on %s for each row execute function commercial_billing.immutable()',t);
  end loop;
  foreach f in array array['private.abandon_withdrawal_review(uuid)'::regprocedure,'private.set_withdrawal_hold(uuid,text)'::regprocedure,'private.record_withdrawal_checks(uuid,text,text,text,text[],text)'::regprocedure,'private.link_withdrawal_transfer(uuid,text,text)'::regprocedure,'private.withdrawal_case_history(uuid)'::regprocedure] loop
    execute format('revoke all on function %s from public',f);
    for g in select distinct r.rolname from pg_proc p cross join lateral aclexplode(p.proacl) a join pg_roles r on r.oid=a.grantee where p.oid=f and a.grantee<>p.proowner loop execute format('revoke all on function %s from %I',f,g); end loop;
    execute format('grant execute on function %s to docked_app',f);
  end loop;
end$$;
