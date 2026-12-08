import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Sql } from "postgres";
import type { CommercialLedger } from "../src/server/commercial-ledger";
import { eligibleMarketPack } from "../src/server/market-funding";
import { claimWeeklyCore } from "../src/server/weekly-core-claim";
import { claimRollingCore, rollingCoreStatus } from "../src/server/rolling-core-claim";
import { commercialPack, standingGoogleCreditSales, type CommercialReceipt } from "../src/core/commercial-billing";

export async function weeklyCoreChecks(f: {
  admin: Sql;
  runtime: Sql;
  ledger: CommercialLedger;
  recipient: string;
  other: string;
  versions: { terms: string; privacy: string };
  authorise: (actor?: string, session?: string) => (tx: Sql) => Promise<void>;
  fingerprint: (financialOnly?: boolean) => Promise<Record<string, string>>;
  fund: (member: string, credits?: number) => Promise<CommercialReceipt>;
  refund: (member: string, receipt: CommercialReceipt) => Promise<unknown>;
  award: () => ReturnType<CommercialLedger["awardPacks"]>;
  seedSport: (sport: "afl" | "nrl") => Promise<void>;
}) {
  const { admin, runtime, recipient, other } = f;
  const session = randomUUID();
  await admin`insert into auth.sessions(id,user_id,not_after) values(${session},${recipient},clock_timestamp()+interval '1 day')`;
  for (const file of [
    "20261124090000_daily_core_rewards",
    "20261124210000_weekly_core_claims",
  ])
    await admin.unsafe(
      readFileSync("supabase/migrations/" + file + ".sql", "utf8"),
    );
  async function member<T>(fn: (tx: Sql) => Promise<T>, sid = session) {
    const result = await runtime.begin(async (raw) => {
      const tx = raw as unknown as Sql;
      await f.authorise(recipient, sid)(tx);
      await tx`select set_config('docked.reward_terms',${f.versions.terms},true),set_config('docked.reward_privacy',${f.versions.privacy},true)`;
      return { value: await fn(tx) };
    });
    return result.value;
  }
  const status = () =>
    member(
      async (tx) =>
        (
          await tx`select commercial_billing.weekly_core_status(${recipient}) result`
        )[0].result,
    );
  const claim = (
    sport = "nfl",
    previous: string | null = null,
    actor = recipient,
  ) =>
    member(
      async (tx) =>
        (
          await tx`select commercial_billing.claim_weekly_core(${actor},${sport},${previous}::uuid) id`
        )[0].id as string,
    );
  const finite = async () =>
    (
      await admin`select md5(string_agg(row(id,lifetime_cap,issued,legacy_issued)::text,',' order by id)) h from commercial_billing.definitions where rarity<>'CORE'`
    )[0].h;
  const money = await f.fingerprint(true),
    finiteBefore = await finite();
  assert.equal((await status()).enabled, false);
  await assert.rejects(claim(), /paused/);
  await admin`update commercial_billing.control set weekly_core_enabled=true`;
  await assert.rejects(
    admin`update commercial_billing.control set daily_core_enabled=true`,
    /constraint/,
  );
  await assert.rejects(claim("nfl", null, other), /eligibility/);
  await assert.rejects(
    member(
      (tx) => tx`select commercial_billing.weekly_core_status(${recipient})`,
      randomUUID(),
    ),
    /eligibility/,
  );
  await assert.rejects(
    member(
      (tx) =>
        tx`select commercial_billing.issue_core_reward(${recipient},'nfl',9,'weekly','anything')`,
    ),
    /permission denied/,
  );
  await admin`update public.profiles set disabled_at=clock_timestamp() where id=${recipient}`;
  await assert.rejects(claim(), /eligibility/);
  await admin`update public.profiles set disabled_at=null where id=${recipient}`;
  for (const kind of ["customer", "system"]) {
    await admin`insert into launch_transition.accounts(user_id,kind) values(${recipient},${kind})`;
    await assert.rejects(claim(), /eligibility/);
    await admin`delete from launch_transition.accounts where user_id=${recipient}`;
  }
  await assert.rejects(claim("nba"), /eligibility/);
  await assert.rejects(claim("afl"), /Insufficient eligible/);
  assert.equal((await status()).packId, null);
  console.log(
    "PASS gate exclusion, member/session binding, closed account, invalid sport, insufficient pool, private issuance primitive",
  );

  // This loopback fixture records the first issuance as three weeks ago to
  // exercise lost responses and missed weeks without editing an immutable row.
  await admin.unsafe(`create function public.fixture_old_weekly_claim() returns trigger language plpgsql as $$
    begin new.created_at:=clock_timestamp()-interval '504 hours'; return new; end $$;
    create trigger fixture_old_weekly_claim before insert on commercial_billing.core_rewards
    for each row execute function public.fixture_old_weekly_claim()`);
  const first = await Promise.all(Array.from({ length: 6 }, () => claim()));
  assert.equal(new Set(first).size, 1);
  await admin.unsafe(
    "drop trigger fixture_old_weekly_claim on commercial_billing.core_rewards; drop function public.fixture_old_weekly_claim()",
  );
  const old = first[0];
  assert.equal((await status()).canClaim, true);
  assert.equal(await claim("nrl"), old);
  await assert.rejects(claim("nrl", old), /Insufficient eligible/);
  // Record the second historical fixture claim two days ago. It is still
  // inside its original weekly window but eligible under a 24-hour cutover.
  await admin.unsafe(`create function public.fixture_cutover_time() returns trigger language plpgsql as $$
    begin new.created_at:=clock_timestamp()-interval '48 hours'; return new; end $$;
    create trigger fixture_cutover_time before insert on commercial_billing.core_rewards
    for each row execute function public.fixture_cutover_time()`);
  const second = await Promise.all(
    Array.from({ length: 6 }, () => claim("nfl", old)),
  );
  assert.equal(new Set(second).size, 1);
  await admin.unsafe(
    "drop trigger fixture_cutover_time on commercial_billing.core_rewards; drop function public.fixture_cutover_time()",
  );
  const id = second[0];
  assert.notEqual(id, old);
  assert.equal(await claim("afl", old), id);
  assert.equal(await claim("nfl"), old);
  const replayedRequest = await member((tx) =>
    claimWeeklyCore(tx, recipient, "afl", null),
  );
  assert.deepEqual(replayedRequest.claimedPack, {
    id: old,
    sport: "nfl",
    opened: false,
  });
  assert.equal(replayedRequest.packId, id);
  assert.equal(replayedRequest.canClaim, false);
  const state = await status();
  assert.equal(state.canClaim, false);
  assert.equal(state.packId, id);
  await assert.rejects(claim("nfl", id), /not due/);
  await assert.rejects(claim("nfl", randomUUID()), /claim changed/);
  const [r] =
    await admin`select count(*)::int n,min(extract(epoch from (${state.nextAt}::timestamptz-created_at))) filter(where id=${id})::int duration from commercial_billing.core_rewards where member_id=${recipient} and origin='weekly'`;
  assert.equal(r.n, 2);
  assert.equal(r.duration, 168 * 3600);
  console.log(
    "PASS two concurrent claim generations; cross-sport and multiweek retries; one claim after three missed weeks; cooldown exactly 168h",
  );
  const [contents] =
    await admin`select count(*)::int n,count(distinct d.player_id)::int players,
    bool_and(d.rarity='CORE' and d.lifetime_cap is null and c.owner_id=${recipient} and
    exists(select 1 from commercial_billing.ownership_events e where e.card=c.id and e.to_member=${recipient})) ok
    from commercial_billing.cards c join commercial_billing.definitions d on d.id=c.definition where c.pack=${id}`;
  assert.deepEqual({ ...contents }, { n: 9, players: 9, ok: true });
  const tradeable = async () =>
    (
      await admin`select count(*)::int n from commercial_billing.packs p where p.id=${id} and ${eligibleMarketPack(admin, "acceptance")}`
    )[0].n;
  assert.equal(await tradeable(), 0);
  const opened = await f.ledger.openPack(recipient, id, async () => {});
  const replay = await f.ledger.openPack(recipient, id, async () => {});
  assert.equal(opened.cards.length, 9);
  assert.deepEqual(
    opened.cards.map((c) => c.id),
    replay.cards.map((c) => c.id),
  );
  assert.equal((await status()).opened, true);
  assert.equal(await tradeable(), 1);
  await assert.rejects(f.ledger.openPack(other, id, async () => {}));
  assert.equal(await finite(), finiteBefore);
  assert.deepEqual(await f.fingerprint(true), money);
  console.log(
    "PASS nine distinct Core players, immutable owner history, open/replay, other-member denial, unchanged finite supply and finances",
  );
  await admin.unsafe(
    readFileSync(
      "supabase/migrations/20261126084538_rolling_core_three.sql",
      "utf8",
    ),
  );
  await admin.unsafe(readFileSync("supabase/migrations/20261127223415_pack_issuance_windows.sql", "utf8"));
  await admin.unsafe(readFileSync("supabase/migrations/20261129032440_isolate_daily_core_reward_lookup.sql", "utf8"));
  await admin.unsafe(readFileSync("supabase/migrations/20261130221950_owner_pack_award_window.sql", "utf8"));
  const rollingStatus = () => member((tx) => rollingCoreStatus(tx, recipient));
  const rollingClaim = (previous: string | null, sport = "nfl") =>
    member((tx) => claimRollingCore(tx, recipient, sport, previous));
  assert.equal((await rollingStatus()).enabled, false);
  await assert.rejects(
    admin`update commercial_billing.control set rolling_core_enabled=true`,
    /constraint/,
  );
  await admin`update commercial_billing.control set weekly_core_enabled=false, rolling_core_enabled=true`;
  const carried = await rollingStatus();
  assert.equal(carried.packId, id);
  assert.equal(carried.canClaim, true);
  assert.equal(carried.opened, true);
  const [policy] = await admin`select approvals->>'validUntil' as expiry from commercial_billing.control where id`;
  const setExpiry = (value: string) =>
    admin`update commercial_billing.control set approvals=jsonb_set(approvals,'{validUntil}',to_jsonb(${value}::text)) where id`;
  await setExpiry("infinity");
  assert.equal((await rollingStatus()).issuancePaused, true);
  await setExpiry("2000-01-01T00:00:00Z");
  const paused = await rollingStatus();
  assert.equal(paused.issuancePaused, true);
  assert.equal(paused.canClaim, false);
  assert.equal(paused.packId, id);
  await assert.rejects(rollingClaim(id), /Commercial approvals required/);
  assert.equal((await rollingStatus()).packId, id);
  await admin`update commercial_billing.control set approvals=approvals||jsonb_build_object('dailyCoreValidUntil','infinity') where id`;
  assert.equal((await rollingStatus()).canClaim, true);
  await assert.rejects(f.award(), /Pack issuance is currently unavailable/);
  await assert.rejects(rollingClaim(null), /claim changed/);
  await assert.rejects(rollingClaim(id, "afl"), /Insufficient eligible/);
  assert.equal((await rollingStatus()).packId, id);
  const parallelClaims = await Promise.all(
    Array.from({ length: 6 }, () => rollingClaim(id)),
  );
  const daily = parallelClaims[0].claimedPack.id;
  assert.equal(new Set(parallelClaims.map((v) => v.claimedPack.id)).size, 1);
  await admin`update commercial_billing.control set approvals=approvals-'dailyCoreValidUntil' where id`;
  const recovered = await rollingClaim(id);
  assert.equal(recovered.claimedPack.id, daily);
  assert.equal(recovered.issuancePaused, true);
  await setExpiry(policy.expiry);
  assert.equal((await rollingClaim(id, "nrl")).claimedPack.id, daily);
  await assert.rejects(rollingClaim(daily, "nrl"), /not due/);
  await assert.rejects(rollingClaim(daily, "nba"), /eligibility/);
  const current = await rollingStatus();
  assert.equal(current.canClaim, false);
  assert.equal(current.packId, daily);
  const [dailyTimes] =
    await admin`select extract(epoch from (${current.nextAt}::timestamptz-created_at))::int as seconds
    from commercial_billing.core_rewards where id=${daily}`;
  assert.equal(dailyTimes.seconds, 86400);
  const dailyCards = await f.ledger.openPack(recipient, daily, async () => {});
  assert.equal(dailyCards.cards.length, 3);
  const [allocation] =
    await admin`select count(distinct d.player_id)::int as players,
    bool_and(d.rarity='CORE' and c.owner_id=${recipient} and d.lifetime_cap is null) as valid
    from commercial_billing.cards c join commercial_billing.definitions d on d.id=c.definition where c.pack=${daily}`;
  assert.deepEqual({ ...allocation }, { players: 3, valid: true });
  await assert.rejects(f.ledger.openPack(other, daily, async () => {}));
  assert.equal(await finite(), finiteBefore);
  assert.deepEqual(await f.fingerprint(true), money);
  console.log(
    "PASS rolling cutover, prior receipt, concurrent single allocation, failed supply rollback, cross-sport 24-hour cooldown, three Core players and unchanged finances",
  );
  // Upgrade with an existing Gridiron receipt still inside its cooldown.
  await admin.unsafe(readFileSync("supabase/migrations/20261208044041_sport_daily_core_claims.sql", "utf8"));
  const sportStatus = (sport: string) => member(tx => rollingCoreStatus(tx, recipient, sport));
  const sportClaim = (sport: string, previous: string | null = null) =>
    member(tx => claimRollingCore(tx, recipient, sport, previous, true));
  assert.equal((await sportStatus("nfl")).packId, daily);
  assert.equal((await sportStatus("nfl")).canClaim, false);
  await assert.rejects(sportClaim("nfl", daily), /not due/);
  await assert.rejects(sportClaim("afl", daily), /claim changed/);
  await assert.rejects(sportClaim("afl"), /Insufficient eligible/);
  await assert.rejects(sportClaim("nba"), /eligibility/);
  await f.seedSport("afl");
  await f.seedSport("nrl");
  const capCheck = await finite();
  const sports = ["afl", "nrl", "afl", "nrl"];
  const prizes = await Promise.all(sports.map(sport => sportClaim(sport)));
  assert.equal(new Set(prizes.map(p => p.claimedPack.id)).size, 2);
  for (const [i,sport] of sports.entries()) {
    const status = await sportStatus(sport);
    assert.equal(status.packId, prizes[i].claimedPack.id);
    assert.equal(status.sport, sport);
    assert.equal(status.canClaim, false);
    await assert.rejects(sportClaim(sport, status.packId), /not due/);
    const opened = await f.ledger.openPack(recipient, status.packId!, async () => {});
    assert.equal(opened.cards.length, 3);
    assert(opened.cards.every(c => c.sport === sport && c.rarity === "CORE"));
  }
  assert.equal(await finite(), capCheck);
  assert.deepEqual(await f.fingerprint(true), money);
  console.log("PASS independent sport cooldowns, historical receipt, retry and concurrent claims, three correct Core cards, unchanged wallets and finite supply");
  // Only this fixture buyer receives synthetic funding, before the general window closes.
  const funded = await f.fund(other);
  await setExpiry("2000-01-01T00:00:00Z");
  const product = commercialPack("nfl","STANDARD",1);
  const request = randomUUID();
  const buy = (key: string = request) => f.ledger.buyPack(other, key,
    {sport:"nfl", family:"STANDARD", size:1, configurationHash:product.configurationHash, confirmed:true}, async () => {});
  await assert.rejects(buy(), /approval expired/);
  await admin`update commercial_billing.control set approvals=approvals||jsonb_build_object('paidPackValidUntil','infinity') where id`;
  assert.equal((await rollingStatus()).issuancePaused,true);
  await assert.rejects(f.fund(recipient), /approval expired/);
  await assert.rejects(f.award(), /Pack issuance is currently unavailable/);
  const before = await f.ledger.wallet(other);
  const purchase = await buy();
  assert.equal((await buy()).id,purchase.id);
  assert.equal((await f.ledger.wallet(other)).spendable,before.spendable-product.priceCredits);
  assert.equal((await f.ledger.openPack(other,purchase.id,async()=>{})).cards.length,1);
  await admin`update commercial_billing.control set approvals=jsonb_set(approvals,'{paidPackValidUntil}','"2000-01-01T00:00:00Z"'::jsonb) where id`;
  await assert.rejects(buy(randomUUID()), /approval expired/);
  await admin`update commercial_billing.control set approvals=approvals||jsonb_build_object('ownerPackAwardValidUntil','infinity') where id`;
  const beforeAward = await f.fingerprint(true);
  const awarded = await f.award();
  for (const pack of awarded.packs) {
    const opened = await f.ledger.openPack(recipient, pack.id, async () => {});
    assert.equal(opened.cards.length, pack.size);
  }
  assert.deepEqual(await f.fingerprint(true), beforeAward);
  await assert.rejects(buy(randomUUID()), /approval expired/);
  await assert.rejects(f.fund(recipient), /approval expired/);
  await admin`update commercial_billing.control set approvals=approvals-'ownerPackAwardValidUntil' where id`;
  await assert.rejects(f.award(), /Pack issuance is currently unavailable/);
  console.log("PASS Owner-only award scope, member opens awarded packs, paid purchases remain gated, unchanged wallets");
  await admin`update commercial_billing.control set approvals=jsonb_set(approvals,'{paidPackValidUntil}','"infinity"'::jsonb) where id`;
  await f.refund(other, funded);
  assert.equal((await f.ledger.wallet(other)).reviewRequired, true);
  await assert.rejects(buy(randomUUID()), /Account review required/);
  await admin.unsafe(readFileSync("supabase/migrations/20261121062000_affordable_credit_products.sql", "utf8"));
  await admin`update commercial_billing.products set approved=true`;
  const creditSales = (value: string) => admin`update commercial_billing.control set approvals=jsonb_set(approvals,'{googlePlayCreditSales}',to_jsonb(${value}::text)) where id`;
  const checkout = (member: string) => f.ledger.checkout(member, async () => {});
  await creditSales(standingGoogleCreditSales);
  const amounts = [700, 1900, 4900, 9900];
  assert.deepEqual((await checkout(recipient)).map(p => p.credits).sort((a,b) => a-b), amounts);
  await assert.rejects(checkout(other), /Account review required/);
  await assert.rejects(f.award(), /Pack issuance is currently unavailable/);
  assert.equal((await rollingStatus()).issuancePaused, true);
  const balance = (await f.ledger.wallet(recipient)).balance;
  const receipts = [];
  for (const credits of amounts) receipts.push(await f.fund(recipient, credits));
  assert.equal((await f.ledger.wallet(recipient)).balance, balance + 17400);
  await admin`update commercial_billing.control set sales_enabled=false where id`;
  await assert.rejects(checkout(recipient), /Commercial feature disabled/);
  await assert.rejects(f.fund(recipient), /Commercial feature disabled/);
  for (const receipt of receipts) await f.refund(recipient, receipt);
  await f.refund(recipient, receipts[0]);
  assert.equal((await f.ledger.wallet(recipient)).balance, balance);
  await admin`update commercial_billing.control set sales_enabled=true where id`;
  await creditSales("unapproved-catalogue");
  await assert.rejects(checkout(recipient), /catalogue approval pending/);
  await creditSales(standingGoogleCreditSales);
  await admin`update commercial_billing.control set approvals=approvals-'playerRights' where id`;
  await assert.rejects(checkout(recipient), /Commercial approval pending/);
  await assert.rejects(buy(), /Commercial approval pending/);
  console.log("PASS four standing Google credit offers, scoped authority, refunds after shutdown, hold, catalogue and approval checks");
  console.log("PASS independent pack windows, Owner award and top-up isolation, required references, single paid debit, refund and recovery hold");
}
