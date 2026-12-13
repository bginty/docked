import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import postgres from "postgres";
import { multiSportDatabase } from "../fixtures/multi-sport-db";
import { CommercialLedger } from "../../src/server/commercial-ledger";
import {
  aflConfiguration,
  nrlConfiguration,
} from "../../src/core/sport-configuration";
import { nflSeven } from "../../src/core/nfl-seven";

test("verified members get a single complete Core bundle, separate from daily and owner packs", async () => {
  const { pg, q, native } = await multiSportDatabase(
    undefined,
    false,
    undefined,
    false,
    false,
    (f) =>
      f < "20261205035005" ||
      /_(sport_daily_core_claims|friend_pack_referrals|core_starters_and_awards)\.sql$/.test(
        f,
      ),
  );
  try {
    const approvals = {
      ...Object.fromEntries(
        [
          "owner",
          "legal",
          "googlePlay",
          "privacy",
          "retention",
          "refundRecovery",
          "playerRights",
          "supplyReconciliation",
        ].map((k) => [k, "ISOLATED FIXTURE"]),
      ),
      validUntil: "2099-01-01",
      coreStarterValidUntil: "2099-01-01",
      ownerPackAwardValidUntil: "2099-01-01",
      withdrawals: false,
      prizes: false,
      paidEntry: false,
      nba: false,
    };
    await q(
      `update commercial_billing.control set environment='acceptance',issuance_enabled=true,rolling_core_enabled=true,
      policy_version='commercial-closed-loop-2026-11-01-v1',approvals=$1`,
      [approvals],
    );
    await q(`insert into private.region_policies(country,state,version,effective_from,effective_to,review_at,approved,minimum_age,evidence)
      values('AU','NSW','test-v1','2020-01-01','2100-01-01','2100-01-01',true,18,'ISOLATED FIXTURE ONLY')`);
    const members: string[] = [];
    const addProfile = (u: string) => q(
      "insert into private.social_profiles(user_id,handle,display_name,visibility) values($1,$2,'Test member','members')",
      [u, "testplayer" + members.length],
    );
    async function member(withProfile = true) {
      const u = randomUUID(),
        session = randomUUID();
      members.push(u);
      await q(
        "insert into auth.users(id,email_confirmed_at,phone,phone_confirmed_at) values($1,now(),$2,now())",
        [u, "6140000000" + members.length],
      );
      await q("insert into auth.sessions(id,user_id) values($1,$2)", [
        session,
        u,
      ]);
      await q(
        "insert into public.profiles(id,country,state,age_attested,accepted_version) values($1,'AU','NSW',true,'test-v1')",
        [u],
      );
      await q(
        "insert into private.consent_events(user_id,purpose,granted,version,actor) values($1,'privacy',true,'test-v1','isolated fixture')",
        [u],
      );
      if (withProfile) await addProfile(u);
      await q(
        `select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false),
        set_config('docked.reward_terms','test-v1',false),set_config('docked.reward_privacy','test-v1',false)`,
        [u, JSON.stringify({ sub: u, session_id: session, aal: "aal2" })],
      );
      return u;
    }
    const claim = (u: string, s: string) =>
      q("select commercial_billing.claim_core_starter($1,$2) sport", [u, s]);
    const old = await member();
    await assert.rejects(claim(old, "afl"), /Starter unavailable/);
    await q(
      "update commercial_billing.control set core_starter_from=clock_timestamp()",
    );
    await assert.rejects(claim(old, "afl"), /Starter unavailable/);
    const sports = [
      { sport: "afl", slots: aflConfiguration.slots },
      { sport: "nrl", slots: nrlConfiguration.slots },
      nflSeven,
    ];
    async function seed({ sport, slots }: (typeof sports)[number]) {
      const positions = slots.flatMap((slot) => slot.positions);
      await q(
        `insert into commercial_billing.definitions(player_id,sport,rarity,lifetime_cap,approved,rights_reference,snapshot)
        select gen_random_uuid(),$1,'RARE',5000,true,'ISOLATED FIXTURE ONLY',
        jsonb_build_object('name','Synthetic '||n,'team','TEST','position',($2::jsonb)->>(n%$3::int),
          'season','ISOLATED','verifiedJerseyNumber',null,'colour','#123456','status','active','synthetic',true)
        from generate_series(1,48) n`,
        [sport, JSON.stringify(positions), positions.length],
      );
    }
    await seed(sports[0]);
    await seed(sports[1]);
    const previous = await member();
    await claim(previous, "nrl");
    await pg.exec(
      readFileSync(
        "supabase/migrations/20261213222247_all_sports_core_starter.sql",
        "utf8",
      ),
    );
    assert.equal((await claim(previous, "all"))[0].sport, "nrl");
    assert.equal(
      (
        await q(
          "select count(*)::int n from commercial_billing.packs where member_id=$1",
          [previous],
        )
      )[0].n,
      3,
    );

    const u = await member();
    const available = async () =>
      (
        await q("select commercial_billing.core_starter_available($1) ready", [
          u,
        ])
      )[0].ready;
    const assertEmpty = async () => {
      for (const [relation, key] of [
        ["cards", "owner_id"],
        ["packs", "member_id"],
        ["core_rewards", "member_id"],
        ["ownership_events", "to_member"],
        ["audit", "actor"],
      ]) {
        assert.equal(
          (
            await q(
              `select count(*)::int n from commercial_billing.${relation} where ${key}=$1`,
              [u],
            )
          )[0].n,
          0,
          relation,
        );
      }
      assert.equal(
        (
          await q(
            "select count(*)::int n from private.social_notifications where dedupe_key='core-welcome:'||$1",
            [u],
          )
        )[0].n,
        0,
      );
    };
    await q("update auth.users set phone_confirmed_at=null where id=$1", [u]);
    await assert.rejects(claim(u, "all"), /eligibility/);
    await q("update auth.users set phone_confirmed_at=now() where id=$1", [u]);
    await assert.rejects(claim(u, "other"), /eligibility/);
    await assert.rejects(claim(u, "all"), /Insufficient eligible Core players/);
    await assertEmpty();
    await seed(sports[2]);
    // Even a failure in the very last pack must unwind both previous sports.
    await pg.exec(`create function qa.interrupt_bundle() returns trigger language plpgsql as $$
      begin if new.claim_key='starter:15' then raise exception 'Interrupted starter'; end if;
      return new; end $$;
      create trigger interrupt_bundle before insert on commercial_billing.core_rewards
      for each row execute function qa.interrupt_bundle();`);
    await assert.rejects(claim(u, "all"), /Interrupted starter/);
    await pg.exec(
      "drop trigger interrupt_bundle on commercial_billing.core_rewards",
    );
    await assertEmpty();
    await pg.exec("set role docked_commercial_app");
    assert.equal(await available(), true);
    if (process.env.AUSTRALIAN_SALARY_TEST_DB) {
      // The fixture validates a disposable loopback URL and creates a private
      // database. Race a second session against the post-verification award.
      const [context] = await q(
        "select current_database() db, current_setting('request.jwt.claims') claims",
      );
      const url = new URL(process.env.AUSTRALIAN_SALARY_TEST_DB);
      url.pathname = "/" + context.db;
      const other = postgres(url.href, { max: 1 });
      try {
        await other`set role docked_commercial_app`;
        await other`select set_config('request.jwt.claim.sub',${u},false),
          set_config('request.jwt.claims',${context.claims},false),
          set_config('docked.reward_terms','test-v1',false),
          set_config('docked.reward_privacy','test-v1',false)`;
        const [setup, shop] = await Promise.all([
          q(
            "select commercial_billing.claim_core_starter($1,'all') bundle where commercial_billing.core_starter_available($1)",
            [u],
          ),
          other`select commercial_billing.claim_core_starter(${u},'all') bundle`,
        ]);
        assert.equal(shop[0].bundle, "all");
        if (setup.length) assert.equal(setup[0].bundle, "all");
      } finally {
        await other.end();
      }
    } else {
      assert.equal((await claim(u, "all"))[0].sport, "all");
    }
    assert.equal(await available(), false);
    assert.equal((await claim(u, "all"))[0].sport, "all");
    assert.equal((await claim(u, "nfl"))[0].sport, "nfl");
    await assert.rejects(claim(old, "all"), /eligibility/);
    await pg.exec("reset role");
    const [welcome] = await q(
      `select count(*)::int n from private.social_notifications
       where dedupe_key='core-welcome:'||$1 and href='/profile/core-starter' and title like '%15%'`,
      [u],
    );
    assert.equal(welcome.n, 1);
    const packs = await q(
      `select p.id, p.product->>'sport' sport, count(*)::int n from commercial_billing.packs p
       join commercial_billing.cards c on c.pack=p.id
       where p.member_id=$1 and p.opened_at is null and p.price=0 and p.product->>'origin'='starter' group by p.id`,
      [u],
    );
    assert.equal(packs.length, 15);
    for (const { sport, slots } of sports) {
      assert.deepEqual(
        packs.filter((p) => p.sport === sport).map((p) => p.n),
        [9, 9, 9, 9, 9],
      );
      const rows = await q(
        `select d.player_id,d.snapshot->>'position' pos from commercial_billing.cards c
        join commercial_billing.definitions d on c.definition=d.id join commercial_billing.ownership_events e on e.card=c.id and e.to_member=c.owner_id
        where c.owner_id=$1 and d.rarity='CORE' and d.sport=$2`,
        [u, sport],
      );
      assert.equal(rows.length, 45);
      assert.equal(new Set(rows.map((r) => r.player_id)).size, 45);
      for (const slot of slots) {
        const i = rows.findIndex((r) => slot.positions.includes(r.pos));
        assert.ok(i >= 0, slot.id);
        rows.splice(i, 1);
      }
    }
    if (native) {
      const ledger = new CommercialLedger(native, "acceptance", {
        active: "local",
        values: { local: randomBytes(32) },
      });
      await pg.exec("set role docked_commercial_app");
      const ids = new Set<string>();
      for (const pack of packs) {
        const opened = await ledger.openPack(u, pack.id, async () => {});
        assert.equal(opened.cards.length, 9);
        for (const card of opened.cards) {
          assert.equal(card.sport, pack.sport);
          assert.equal(card.rarity, "CORE");
          ids.add(card.id);
        }
      }
      assert.equal(ids.size, 135);
      assert.equal((await claim(u, "all"))[0].sport, "all");
      await pg.exec("reset role");
    }
    await q("select commercial_billing.claim_sport_rolling_core($1,$2,null)", [
      u,
      "afl",
    ]);
    assert.equal(
      (
        await q(
          "select count(*)::int n from commercial_billing.cards where owner_id=$1",
          [u],
        )
      )[0].n,
      138,
    );
    // Some members verify their phone before choosing their public username.
    const late = await member(false);
    await claim(late, "all");
    await addProfile(late);
    const [lateWelcome] = await q(
      "select count(*)::int n from private.social_notifications where dedupe_key='core-welcome:'||$1 and title like '%15%'",
      [late],
    );
    assert.equal(lateWelcome.n, 1);
    const owner = await member();
    const command = {
      request: randomUUID(),
      member: members[1],
      reason: "PROMOTION",
      confirmed: true,
      reference: "Core giveaway",
      lines: [
        {
          sport: "afl",
          family: "CORE",
          size: 9,
          quantity: 2,
          configurationHash: "a".repeat(64),
        },
      ],
    };
    const product = {
      sport: "afl",
      type: "CORE",
      cards: 9,
      configurationHash: "a".repeat(64),
      name: "Core 9 Pack",
      priceCredits: 0,
      origin: "award",
    };
    const award = () =>
      q(
        `select id from commercial_billing.create_pack_award($1,$2,$3,$4,'test-v1','test-v1')`,
        [owner, command, "b".repeat(64), JSON.stringify([product, product])],
      );
    await assert.rejects(award(), /[Oo]wner/);
    await q("insert into private.roles(user_id,role) values($1,'owner')", [
      owner,
    ]);
    await pg.exec("set role docked_commercial_app");
    const receipt = (await award())[0].id;
    assert.equal((await award())[0].id, receipt);
    await pg.exec("reset role");
    const awards = await q(
      `select p.award_index,count(*)::int n from commercial_billing.packs p join commercial_billing.cards c on c.pack=p.id
      where p.award_id=$1 and p.member_id=$2 and p.price=0 and p.opened_at is null group by p.award_index order by 1`,
      [receipt, members[1]],
    );
    assert.deepEqual(
      [...awards],
      [
        { award_index: 0, n: 9 },
        { award_index: 1, n: 9 },
      ],
    );
    assert.equal(
      (
        await q(
          "select count(*)::int n from commercial_billing.definitions where rarity='RARE' and issued<>0",
        )
      )[0].n,
      0,
    );
  } finally {
    await pg.close();
  }
});
