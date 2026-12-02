import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Sql } from "postgres";
import type { CommercialLedger } from "../src/server/commercial-ledger";
import { commercialPack } from "../src/core/commercial-billing";

export async function dailyCoreChecks(f: {
  admin: Sql;
  runtime: Sql;
  ledger: CommercialLedger;
  recipient: string;
  other: string;
  versions: { terms: string; privacy: string };
  fingerprint: (financialOnly?: boolean) => Promise<Record<string, string>>;
  authorise: (actor?: string, session?: string) => (tx: Sql) => Promise<void>;
}) {
  const { admin, runtime, recipient, other, versions } = f;
  const session = randomUUID();
  await admin`insert into auth.sessions(id,user_id,not_after) values(${session},${recipient},clock_timestamp()+interval '1 day')`;
  await admin.unsafe(
    readFileSync(
      "supabase/migrations/20261124090000_daily_core_rewards.sql",
      "utf8",
    ),
  );
  async function asMember<T>(
    run: (tx: Sql) => Promise<T>,
    activeSession = session,
  ) {
    const result = await runtime.begin(async (raw) => {
      const tx = raw as unknown as Sql;
      await f.authorise(recipient, activeSession)(tx);
      await tx`select set_config('docked.reward_terms',${versions.terms},true),set_config('docked.reward_privacy',${versions.privacy},true)`;
      return { value: await run(tx) };
    });
    return result.value;
  }
  const status = async () =>
    asMember(
      async (tx) =>
        (
          await tx`select commercial_billing.daily_core_status(${recipient}) status`
        )[0].status,
    );
  const first = await status();
  assert.equal(first.enabled, false);
  assert.equal(first.packId, null);
  const claim = async (sport = "nfl", day = first.window, member = recipient) =>
    asMember(
      async (tx) =>
        (
          await tx`select commercial_billing.claim_daily_core(${member},${sport},${day}::date) id`
        )[0].id as string,
    );
  await assert.rejects(claim(), /paused/);
  console.log("PASS disabled migration cannot mint or claim");
  await admin`update commercial_billing.control set daily_core_enabled=true`;
  await assert.rejects(claim("nfl", "2000-01-01"), /window changed/);
  assert.deepEqual(
    (
      await admin`select to_char(commercial_billing.daily_core_day(t),'YYYY-MM-DD') as window_day from (values
    ('2026-10-03T22:59:59Z'::timestamptz),('2026-10-03T23:00:00Z'::timestamptz),
    ('2026-04-04T22:59:59Z'::timestamptz),('2026-04-04T23:00:00Z'::timestamptz)) x(t)`
    ).map((r) => r.window_day),
    ["2026-10-04", "2026-10-04", "2026-04-04", "2026-04-05"],
  );
  const spring =
    await admin`select commercial_billing.daily_core_day('2026-10-03T21:59:59Z')::text before,commercial_billing.daily_core_day('2026-10-03T22:00:00Z')::text after`;
  assert.deepEqual(
    { ...spring[0] },
    { before: "2026-10-03", after: "2026-10-04" },
  );
  console.log(
    "PASS Sydney 9am rollover on both daylight-saving boundaries and stale window refusal",
  );
  await assert.rejects(claim("nfl", first.window, other), /eligibility/);
  await assert.rejects(
    asMember(
      async (tx) =>
        tx`select commercial_billing.daily_core_status(${recipient})`,
      randomUUID(),
    ),
    /eligibility/,
  );
  await assert.rejects(
    asMember(
      async (tx) =>
        tx`select commercial_billing.issue_core_reward(${recipient},'nfl',9,'referral','anything')`,
    ),
    /permission denied/,
  );
  await admin`update public.profiles set disabled_at=clock_timestamp() where id=${recipient}`;
  await assert.rejects(claim(), /eligibility/);
  await admin`update public.profiles set disabled_at=null where id=${recipient}`;
  console.log(
    "PASS actor/session binding, disabled account and private mint primitive",
  );
  const financial = await f.fingerprint(true);
  const limited = async () =>
    (
      await admin`select sum(issued)::text i,sum(lifetime_cap)::text c from commercial_billing.definitions where rarity<>'CORE'`
    )[0];
  const before = await limited();
  await assert.rejects(claim("afl"), /Insufficient eligible Core players/);
  assert.equal((await status()).packId, null);
  const results = await Promise.all(Array.from({ length: 6 }, () => claim()));
  assert.equal(new Set(results).size, 1);
  const [pack] =
    await admin`select count(*)::int n,count(distinct d.player_id)::int players,
    bool_and(d.lifetime_cap is null and d.rarity='CORE' and c.owner_id=${recipient} and c.serial=d.issued) valid
    from commercial_billing.cards c join commercial_billing.definitions d on d.id=c.definition where c.pack=${results[0]}`;
  assert.deepEqual({ ...pack }, { n: 3, players: 3, valid: true });
  assert.equal(await claim("afl"), results[0]);
  const recovery = await status();
  assert.equal(recovery.packId, results[0]);
  assert.equal(recovery.sport, "nfl");
  assert.equal(
    (await f.ledger.openPack(recipient, results[0], async () => {})).cards
      .length,
    3,
  );
  assert.equal((await status()).opened, true);
  assert.equal(
    (await f.ledger.openPack(recipient, results[0], async () => {})).cards
      .length,
    3,
  );
  assert.deepEqual(await f.fingerprint(true), financial);
  assert.deepEqual(await limited(), before);
  console.log(
    "PASS six concurrent claims, cross-sport retry, no partial pack, open/replay, three distinct Core cards, finite supply and finance preserved",
  );
  const paid = commercialPack("nfl", "STANDARD", 3);
  await assert.rejects(
    f.ledger.buyPack(
      recipient,
      randomUUID(),
      {
        sport: "nfl",
        family: "STANDARD",
        size: 3,
        confirmed: true,
        configurationHash: paid.configurationHash,
      },
      async () => {},
    ),
    /Insufficient Docked Credits/,
  );
  console.log("PASS existing paid purchase still checks the real wallet");
  await admin.begin(async (raw) => {
    const tx = raw as unknown as Sql;
    await f.authorise()(tx);
    const [report] =
      await tx`select private.owner_command_centre(now()-interval '1 day',now()+interval '1 day') value`;
    assert.equal(report.value.metrics.paidPacks, 0);
    const [detail] =
      await tx`select detail from private.public_admin_records() where category='packs' and id=${results[0]}`;
    assert.match(detail.detail, /Free Core reward/);
  });
  console.log(
    "PASS free pack excluded from paid sales and identified in Owner records",
  );
  if (process.env.DOCKED_REFERRAL_CORE_CHECK === "1") {
    const { referralCoreChecks } =
      await import("./referral-core-postgres-checks");
    await referralCoreChecks({ ...f, asMember });
  }
}
