import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { multiSportDatabase } from "../fixtures/multi-sport-db";
import {
  aflConfiguration,
  nrlConfiguration,
} from "../../src/core/sport-configuration";
import { nflSeven } from "../../src/core/nfl-seven";

test("verified members get a single complete Core bundle, separate from daily and owner packs", async () => {
  const { pg, q } = await multiSportDatabase(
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
    async function member() {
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
      await q(
        "insert into private.social_profiles(user_id,handle,display_name,visibility) values($1,$2,'Test member','members')",
        [u, "testplayer" + members.length],
      );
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
    for (const { sport, slots } of [
      { sport: "afl", slots: aflConfiguration.slots },
      { sport: "nrl", slots: nrlConfiguration.slots },
      nflSeven,
    ]) {
      const u = await member();
      await q("update auth.users set phone_confirmed_at=null where id=$1", [u]);
      await assert.rejects(claim(u, sport), /eligibility/);
      await q("update auth.users set phone_confirmed_at=now() where id=$1", [
        u,
      ]);
      await assert.rejects(
        claim(u, sport),
        /Insufficient eligible Core players/,
      );
      const positions = slots.flatMap((slot) => slot.positions);
      await q(
        `insert into commercial_billing.definitions(player_id,sport,rarity,lifetime_cap,approved,rights_reference,snapshot)
        select gen_random_uuid(),$1,'RARE',5000,true,'ISOLATED FIXTURE ONLY',
        jsonb_build_object('name','Synthetic '||n,'team','TEST','position',($2::jsonb)->>(n%$3::int),
          'season','ISOLATED','verifiedJerseyNumber',null,'colour','#123456','status','active','synthetic',true)
        from generate_series(1,48) n`,
        [sport, JSON.stringify(positions), positions.length],
      );
      const [welcome] = await q(
        `select count(*)::int n from private.social_notifications
        where dedupe_key='core-welcome:'||$1 and href='/profile/core-starter'`,
        [u],
      );
      assert.equal(welcome.n, 1);
      if (sport === "afl") {
        // A failure after the first 18 cards must leave no receipt or cards behind.
        await pg.exec(`create function qa.interrupt_bundle() returns trigger language plpgsql as $$
          begin if new.claim_key='starter:3' then raise exception 'Interrupted starter'; end if;
          return new; end $$;
          create trigger interrupt_bundle before insert on commercial_billing.core_rewards
          for each row execute function qa.interrupt_bundle();`);
        await assert.rejects(claim(u, sport), /Interrupted starter/);
        await pg.exec(
          "drop trigger interrupt_bundle on commercial_billing.core_rewards",
        );
        for (const relation of ["cards", "packs", "core_rewards"])
          assert.equal(
            (
              await q(
                `select count(*)::int n from commercial_billing.${relation}`,
              )
            )[0].n,
            0,
          );
      }
      await pg.exec("set role docked_commercial_app");
      assert.equal(
        (
          await q(
            "select commercial_billing.core_starter_available($1) ready",
            [u],
          )
        )[0].ready,
        true,
      );
      assert.equal((await claim(u, sport))[0].sport, sport);
      assert.equal(
        (
          await q(
            "select commercial_billing.core_starter_available($1) ready",
            [u],
          )
        )[0].ready,
        false,
      );
      assert.equal(
        (await claim(u, sport === "afl" ? "nfl" : "afl"))[0].sport,
        sport,
      );
      await assert.rejects(claim(old, sport), /eligibility/);
      await pg.exec("reset role");
      const packs = await q(
        `select p.id,count(*)::int n from commercial_billing.packs p join commercial_billing.cards c on c.pack=p.id
        where p.member_id=$1 and p.opened_at is null and p.price=0 and p.product->>'origin'='starter' group by p.id`,
        [u],
      );
      assert.deepEqual(
        packs.map((p) => p.n),
        [9, 9, 9],
      );
      const rows = await q(
        `select d.player_id,d.snapshot->>'position' pos from commercial_billing.cards c
        join commercial_billing.definitions d on c.definition=d.id join commercial_billing.ownership_events e on e.card=c.id and e.to_member=c.owner_id
        where c.owner_id=$1 and d.rarity='CORE' and d.sport=$2`,
        [u, sport],
      );
      assert.equal(new Set(rows.map((r) => r.player_id)).size, 27);
      for (const slot of slots) {
        const i = rows.findIndex((r) => slot.positions.includes(r.pos));
        assert.ok(i >= 0, slot.id);
        rows.splice(i, 1);
      }
      await q(
        "select commercial_billing.claim_sport_rolling_core($1,$2,null)",
        [u, sport],
      );
      assert.equal(
        (
          await q(
            "select count(*)::int n from commercial_billing.cards where owner_id=$1",
            [u],
          )
        )[0].n,
        30,
      );
    }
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
    assert.deepEqual(awards, [
      { award_index: 0, n: 9 },
      { award_index: 1, n: 9 },
    ]);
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
