-- Verification records for manual AUD payouts. Installing these three private
-- tables does not collect identity documents, authorise payments or change a wallet.
set local lock_timeout = '2s';

create table commercial_billing.withdrawal_identities (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references commercial_billing.accounts(member_id),
  revision integer not null check (revision > 0),
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
  evidence jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (member_id, revision),
  check (jsonb_typeof(evidence) = 'object' and
    evidence - array['provider','providerEnvironment','providerApplicantId','providerReviewId',
      'providerReviewedAt','checkedAt','status','country','adult','evidenceReference','legalNameHash'] = '{}'::jsonb),
  check ((jsonb_typeof(evidence->'provider') = 'string' and length(evidence->>'provider') > 0
    and evidence->>'providerEnvironment' in ('acceptance','production')
    and evidence->>'status' in ('pending','approved','rejected')
    and jsonb_typeof(evidence->'evidenceReference') = 'string'
    and length(evidence->>'evidenceReference') between 8 and 240) is true),
  check (evidence->>'status' <> 'approved' or (
    evidence->'adult' = 'true'::jsonb and evidence->>'country' = 'AU'
    and evidence->>'legalNameHash' ~ '^[a-f0-9]{64}$'
    and length(evidence->>'providerReviewId') > 0
    and length(evidence->>'providerApplicantId') > 0
    and length(evidence->>'providerReviewedAt') > 0
    and length(evidence->>'checkedAt') > 0) is true)
);

create table commercial_billing.withdrawal_destinations (
  id uuid primary key,
  member_id uuid not null,
  identity_revision integer not null,
  ciphertext_hash text not null check (ciphertext_hash ~ '^[a-f0-9]{64}$'),
  mask text not null check (mask ~ '^[*]{4}[0-9]{4}$'),
  created_at timestamptz not null default clock_timestamp(),
  unique (id, identity_revision),
  foreign key (member_id, identity_revision)
    references commercial_billing.withdrawal_identities(member_id, revision)
);
create index withdrawal_destination_member_history on commercial_billing.withdrawal_destinations
  (member_id, identity_revision, created_at desc);

create table commercial_billing.withdrawal_beneficiary_verifications (
  id uuid primary key default gen_random_uuid(),
  destination uuid not null,
  identity_revision integer not null,
  verified boolean not null,
  reviewer uuid not null,
  evidence_reference text not null check (length(evidence_reference) between 8 and 240),
  reason text not null check (length(reason) between 12 and 600),
  created_at timestamptz not null default clock_timestamp(),
  foreign key (destination, identity_revision)
    references commercial_billing.withdrawal_destinations(id, identity_revision)
);
create index withdrawal_beneficiary_current on commercial_billing.withdrawal_beneficiary_verifications
  (destination, identity_revision, created_at desc, id desc);

-- Strip inherited default grants on only the new relations. They have no
-- runtime policies until a verified provider is connected to the member flow.
do $$
declare
  target regclass;
  grantee_name name;
begin
  foreach target in array array[
    'commercial_billing.withdrawal_identities'::regclass,
    'commercial_billing.withdrawal_destinations'::regclass,
    'commercial_billing.withdrawal_beneficiary_verifications'::regclass
  ] loop
    execute format('alter table %s enable row level security', target);
    execute format('revoke all on table %s from public', target);
    for grantee_name in
      select distinct role.rolname from pg_class c
      cross join lateral aclexplode(c.relacl) perm
      join pg_roles role on role.oid = perm.grantee
      where c.oid = target and perm.grantee <> c.relowner
    loop
      execute format('revoke all on table %s from %I', target, grantee_name);
    end loop;
    execute format('create trigger withdrawal_verification_immutable before update or delete on %s
      for each row execute function commercial_billing.immutable()', target);
  end loop;
end
$$;
