import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Sql } from "postgres";
import type { CommercialLedger } from "../src/server/commercial-ledger";

// Only called after owner-pack-awards-postgres verifies the loopback database.
export async function referralCampaignChecks(f: {
  admin: Sql;
  runtime: Sql;
  ledger: CommercialLedger;
  identity: (id: string, role?: string, session?: string) => Promise<void>;
  authorise: (id: string, session: string) => (tx: Sql) => Promise<void>;
  versions: { terms: string; privacy: string };
}) {
  const { admin, runtime, versions } = f;
  async function createMember(role?: string) {
    const user = { id: randomUUID(), session: randomUUID() };
    await f.identity(user.id, role, user.session);
    await admin`update auth.users set created_at=clock_timestamp() where id=${user.id}`;
    return user;
  }
  type Member = Awaited<ReturnType<typeof createMember>>;
  async function asMember<T>(member: Member, fn: (tx: Sql) => Promise<T>) {
    const result = await runtime.begin(async (raw) => {
      const tx = raw as unknown as Sql;
      await f.authorise(member.id, member.session)(tx);
      await tx`select set_config('docked.reward_terms',${versions.terms},true),set_config('docked.reward_privacy',${versions.privacy},true)`;
      return { value: await fn(tx) };
    });
    return result.value;
  }
  const panel = (m: Member) =>
    asMember(
      m,
      async (tx) =>
        (
          await tx`select commercial_billing.referral_panel(${versions.terms},${versions.privacy}) value`
        )[0].value,
    );
  const confirm = (m: Member) =>
    asMember(m, async (tx) => {
      await tx`select commercial_billing.confirm_referral(${versions.terms},${versions.privacy})`;
    });
  const key = "fixture-campaign-v1";
  const oldBind = async (m: Member, code: string) =>
    (await admin`select private.bind_signup_referral(${m.id},${code}) ok`)[0]
      .ok;
  const bind = async (m: Member, code: string, disclosed = key) =>
    (
      await admin`select private.bind_signup_referral(${m.id},${code},${disclosed}) ok`
    )[0].ok;
  const open = async () =>
    (await admin`select private.referral_program_open() open`)[0].open;
  const count = async (key: string) =>
    (
      await admin`select qualified_count n from private.referral_campaigns where version=${key}`
    )[0].n;
  const status = async () =>
    (await admin`select private.referral_campaign_status() status`)[0].status;
  const sponsor = await createMember();
  const code = (await panel(sponsor)).code;
  const historical = await createMember();
  assert.equal(await oldBind(historical, code), true);
  await admin`update private.referral_policy set enabled=false`;
  await admin.begin(async (tx) => {
    await tx.unsafe(
      readFileSync(
        "supabase/migrations/20261124140000_finite_referral_campaigns.sql",
        "utf8",
      ),
    );
  });
  await admin`update private.referral_policy set enabled=true`;
  assert.equal(await open(), false);
  assert.equal(await status(), null);
  assert.equal(
    (await admin`select private.referral_code_available(${code}) ok`)[0].ok,
    false,
  );
  for (const role of [
    "anon",
    "authenticated",
    "service_role",
    "docked_app",
    "docked_beta_app",
    "docked_commercial_app",
  ]) {
    const [perms] =
      await admin`select has_table_privilege(${role},'private.referral_campaigns','SELECT,INSERT,UPDATE,DELETE') any`;
    assert.equal(perms.any, false);
  }
  await confirm(historical);
  assert.equal(
    (
      await admin`select count(*)::int n from private.referral_spins where joined=${historical.id}`
    )[0].n,
    1,
  );
  console.log(
    "PASS empty campaign is closed; campaign table protected; legacy eligible referral can still vest",
  );

  // Use the database's own clock so this runs independently of machine time zone.
  await admin`insert into private.referral_campaigns(version,opens_at,closes_at,states,qualification_limit,rules_path,published_at)
    values('fixture-past-v1',clock_timestamp()-interval '6 days',clock_timestamp()-interval '5 days',array['NSW'],2,'/rewards/fixture-past-v1.pdf',clock_timestamp()-interval '7 days'),
    ('fixture-future-v1',clock_timestamp()+interval '5 days',clock_timestamp()+interval '6 days',array['NSW'],2,'/rewards/fixture-future-v1.pdf',clock_timestamp())`;
  assert.equal(await open(), false);
  const rejected = await createMember();
  assert.equal(await bind(rejected, code), false);
  // A previously bound entrant first confirms their phone after the deadline.
  // Model the persisted, pre-deadline bind; let the live qualification path run.
  const late = await createMember();
  await admin`insert into private.referral_signups(joined,sponsor,weights,campaign_version,recorded_at)
    values(${late.id},${sponsor.id},array[5,3,1],'fixture-past-v1',clock_timestamp()-interval '5 days 1 hour')`;
  await confirm(late);
  assert.equal(await count("fixture-past-v1"), 0);
  assert.equal(
    (
      await admin`select count(*)::int n from private.referral_spins where joined=${late.id}`
    )[0].n,
    0,
  );
  await admin`insert into private.referral_campaigns(version,opens_at,closes_at,states,qualification_limit,rules_path,published_at)
   values(${key},clock_timestamp()-interval '1 minute',clock_timestamp()+interval '1 day',array['NSW'],2,'/rewards/fixture-campaign-v1.pdf',clock_timestamp()-interval '2 minutes')`;
  assert.equal(await open(), true);
  const publicTerms = await status();
  assert.equal(publicTerms.version, key);
  assert.equal(publicTerms.open, true);
  assert.equal(publicTerms.limit, 2);
  assert.deepEqual(publicTerms.states, ["NSW"]);
  assert.equal(
    Date.parse(publicTerms.opensAt) < Date.parse(publicTerms.closesAt),
    true,
  );
  await assert.rejects(
    admin`update private.referral_campaigns set qualification_limit=3 where version=${key}`,
  );
  assert.equal(
    (await admin`select private.referral_code_available(${code},'NSW') ok`)[0]
      .ok,
    true,
  );
  assert.equal(
    (await admin`select private.referral_code_available(${code},'VIC') ok`)[0]
      .ok,
    false,
  );
  const staff = await createMember("owner");
  assert.equal(await bind(staff, code), false);
  await admin`insert into private.roles(user_id,role) values(${sponsor.id},'owner')`;
  assert.equal(
    (await admin`select private.referral_code_available(${code},'NSW') ok`)[0]
      .ok,
    false,
  );
  await admin`delete from private.roles where user_id=${sponsor.id}`;
  await admin`update public.profiles set state='VIC' where id=${rejected.id}`;
  assert.equal(await bind(rejected, code), false);
  await admin`update private.roles set role='admin' where user_id=${staff.id}`;
  assert.equal(await bind(staff, code), false);
  console.log(
    "PASS scheduled close/open boundaries, immutable rules, eligible region, Owner and Admin exclusion",
  );

  const first = await createMember();
  assert.equal(await oldBind(first, code), false);
  assert.equal(await bind(first, code, "superseded-fixture-terms"), false);
  assert.equal(await bind(first, code), true);
  await Promise.all(Array.from({ length: 5 }, () => confirm(first)));
  assert.equal(await count(key), 1);
  const others = await Promise.all(
    Array.from({ length: 5 }, () => createMember()),
  );
  for (const m of others) assert.equal(await bind(m, code), true);
  await Promise.all(others.map(confirm));
  assert.equal(await count(key), 2);
  const tickets =
    await admin`select t.id from private.referral_spins t where t.joined=any(${admin.array(others.map((m) => m.id))}::uuid[])`;
  assert.equal(tickets.length, 1);
  assert.equal(await open(), false);
  assert.equal(await bind(await createMember(), code), false);
  const afterCap = await panel(sponsor);
  assert.equal(afterCap.code, null);
  assert.equal(afterCap.available, 3);
  const id = tickets[0].id;
  const redeem = () =>
    asMember(sponsor, (tx) =>
      f.ledger.redeemReferral(tx, sponsor.id, id, "nfl", versions),
    );
  await admin`update private.referral_policy set enabled=false`;
  await assert.rejects(redeem);
  await admin`update private.referral_policy set enabled=true`;
  const result = await redeem();
  assert.equal(result.id, id);
  assert.equal(result.type, "STANDARD");
  assert.deepEqual(await redeem(), result);
  assert.equal(await count(key), 2);
  console.log(
    "PASS concurrent duplicate callbacks count once; five members contest final place; cap closes entries; saved wins redeem after close and survive emergency stop and replay",
  );
}
