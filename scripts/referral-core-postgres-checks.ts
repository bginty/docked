import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Sql } from "postgres";
import type { CommercialLedger } from "../src/server/commercial-ledger";
import { commercialPack } from "../src/core/commercial-billing";
import { eligibleMarketPack } from "../src/server/market-funding";

export async function referralCoreChecks(f: {
  admin: Sql;
  recipient: string;
  other: string;
  ledger: CommercialLedger;
  versions: { terms: string; privacy: string };
  authorise: (actor?: string, session?: string) => (tx: Sql) => Promise<void>;
  asMember: <T>(fn: (tx: Sql) => Promise<T>) => Promise<T>;
}) {
  const { admin, recipient, other, asMember, versions } = f;
  // Complete the narrow synthetic auction fixture with real prerequisites used
  // by the referral verifier, then load the exact Production authorisation SQL.
  await admin.unsafe(`
    alter table auth.users add column created_at timestamptz;
    alter table private.social_profiles add column id uuid default gen_random_uuid(), add column status text default 'active';
    create table private.social_blocks(actor_id uuid, target_id uuid)
  `);
  const source = readFileSync(
    "supabase/migrations/20261113003000_commercial_market_request_guards.sql",
    "utf8",
  );
  const from = source.indexOf(
    "create or replace function commercial_billing.market_party_allowed",
  );
  const to = source.indexOf(
    "create or replace function commercial_billing.market_listing_guard",
    from,
  );
  assert(from >= 0 && to > from);
  await admin.unsafe(source.slice(from, to));
  await admin.unsafe(
    readFileSync(
      "supabase/migrations/20261124093000_verified_referral_spins.sql",
      "utf8",
    ),
  );
  const panel = () =>
    asMember(
      async (tx) =>
        (
          await tx`select commercial_billing.referral_panel(${versions.terms},${versions.privacy}) data`
        )[0].data,
    );
  assert.deepEqual(await panel(), { enabled: false });
  await admin`update private.referral_policy set enabled=true,weights=array[0,10000,0]`;
  const code = (await panel()).code;
  await admin`update auth.users set created_at=clock_timestamp() where id=${other}`;
  const [bound] =
    await admin`select private.bind_signup_referral(${other},${code}) ok`;
  assert.equal(bound.ok, true);
  const next = await panel();
  assert.equal(next.available, 1);
  const id = next.next.id;
  const redeem = () =>
    asMember(
      async (tx) =>
        (
          await tx`select commercial_billing.redeem_referral_spin(${id},'nfl',${versions.terms},${versions.privacy}) data`
        )[0].data,
    );
  const [balanceBefore] =
    await admin`select count(*)::int n from commercial_billing.journals`;
  const [supplyBefore] =
    await admin`select sum(issued)::text n from commercial_billing.definitions where rarity<>'CORE'`;
  const results = await Promise.all(Array.from({ length: 6 }, redeem));
  for (const result of results) assert.deepEqual(result, results[0]);
  assert.equal(results[0].count, 3);
  const cardCount = await f.ledger.openPack(
    recipient,
    results[0].id,
    async () => {},
  );
  assert.equal(cardCount.cards.length, 3);
  const [pack] =
    await admin`select count(*)::int n,bool_and(c.owner_id=${recipient} and d.rarity='CORE') valid
    from commercial_billing.cards c join commercial_billing.definitions d on c.definition=d.id where c.pack=${results[0].id}`;
  assert.equal(pack.n, 3);
  assert.equal(pack.valid, true);
  assert.equal((await panel()).available, 0);
  const [balanceAfter] =
    await admin`select count(*)::int n from commercial_billing.journals`;
  const [supplyAfter] =
    await admin`select sum(issued)::text n from commercial_billing.definitions where rarity<>'CORE'`;
  assert.equal(balanceAfter.n, balanceBefore.n);
  assert.equal(supplyAfter.n, supplyBefore.n);
  console.log(
    "PASS real referral SQL and shared allocator, six concurrent redemptions, one unopened Core pack, reveal, permanent supply and financial journal checks",
  );
  await admin`update private.referral_policy set enabled=false`;
  for (const name of [
    "20261124120000_standard_referral_pack_origin",
    "20261124121000_referral_nine_outcomes",
  ])
    await admin.begin(async (sql) => {
      await sql.unsafe(
        readFileSync("supabase/migrations/" + name + ".sql", "utf8"),
      );
    });
  await admin`update private.referral_policy set enabled=true`;
  assert.equal(
    (
      await asMember((tx) =>
        f.ledger.redeemReferral(tx, recipient, id, "nfl", versions),
      )
    ).type,
    "CORE",
  );
  await assert.rejects(
    asMember(
      (tx) =>
        tx`select commercial_billing.issue_referral_standard(${recipient},'nfl',9,${id})`,
    ),
    /permission denied/,
  );
  for (const [slot, size] of [
    [0, 1],
    [1, 3],
    [5, 9],
  ] as const) {
    // Additional synthetic qualified tickets exercise all pack sizes deterministically.
    const [signup] =
      await admin`insert into private.referral_signups(joined,sponsor,weights) values(gen_random_uuid(),${recipient},array[5,3,1]) returning joined`;
    const [earned] =
      await admin`insert into private.referral_spins(joined,phone_fingerprint) values(${signup.joined},uuid_send(gen_random_uuid())) returning id`;
    await admin`update private.referral_spins set draw=${slot} where id=${earned.id}`;
    const redeemStandard = (sport: "nfl" | "nrl") =>
      asMember((tx) =>
        f.ledger.redeemReferral(tx, recipient, earned.id, sport, versions),
      );
    const financial = async () =>
      (
        await admin`select (select count(*)::int from commercial_billing.journals) journals,
      (select count(*)::int from commercial_billing.lots) lots,(select count(*)::int from commercial_billing.packs where price>0) paid`
      )[0];
    const finite = async () =>
      Number(
        (
          await admin`select sum(issued) n from commercial_billing.definitions where rarity<>'CORE'`
        )[0].n,
      );
    const beforeFinancial = { ...(await financial()) },
      beforeFinite = await finite();
    await assert.rejects(
      asMember(
        (tx) =>
          tx`select commercial_billing.redeem_referral_spin(${earned.id},'nfl',${versions.terms},${versions.privacy})`,
      ),
      /must commit together/,
    );
    if (size === 9)
      await assert.rejects(redeemStandard("nrl"), /supply unavailable/);
    const all = await Promise.all(
      Array.from({ length: 6 }, () => redeemStandard("nfl")),
    );
    for (const result of all)
      assert.deepEqual(result, {
        id: earned.id,
        count: size,
        sport: "nfl",
        type: "STANDARD",
        slot,
      });
    assert.equal((await finite()) - beforeFinite, size);
    assert.deepEqual({ ...(await financial()) }, beforeFinancial);
    const [issued] =
      await admin`select product,price,funding,referral_spin_id,opened_at from commercial_billing.packs where id=${earned.id}`;
    assert.deepEqual(issued.product, commercialPack("nfl", "STANDARD", size));
    assert.equal(issued.referral_spin_id, earned.id);
    assert.equal(Number(issued.price), 0);
    assert.deepEqual(issued.funding, []);
    assert.equal(issued.opened_at, null);
    const receipt = await f.ledger.openPack(
      recipient,
      earned.id,
      async () => {},
    );
    assert.equal(receipt.cards.length, size);
    assert.equal(new Set(receipt.cards.map((c) => c.player_id)).size, size);
    assert(receipt.cards.every((c) => c.rarity !== "CORE"));
    const [market] =
      await admin`select ${eligibleMarketPack(admin, "acceptance")} eligible from commercial_billing.packs p where p.id=${earned.id}`;
    assert.equal(market.eligible, true);
    await assert.rejects(
      f.ledger.buyPack(
        recipient,
        earned.id,
        {
          sport: "nfl",
          family: "STANDARD",
          size,
          configurationHash: issued.product.configurationHash,
          confirmed: true,
        },
        async () => {},
      ),
      /conflicts/,
    );
    await admin.begin(async (raw) => {
      const tx = raw as unknown as Sql;
      await f.authorise()(tx);
      const [detail] =
        await tx`select detail from private.public_admin_records() where category='packs' and id=${earned.id}`;
      assert.match(detail.detail, /Free Standard referral/);
      const [report] =
        await tx`select private.owner_command_centre(now()-interval '1 day',now()+interval '1 day') value`;
      assert.equal(report.value.metrics.paidPacks, 0);
    });
  }
  console.log(
    "PASS 1/3/9 Standard referrals use the matching commercial catalogue, stock, exact single-grant supply and custody; six retries per size, no credit journal, paid sale or lot",
  );
}
