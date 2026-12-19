import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { commercialTestDatabase } from "../fixtures/commercial-test-db";
import { initialMemberTestCredits } from "../../src/core/member-test-wallet";
import { CommercialLedger } from "../../src/server/commercial-ledger";
import { CommercialMemberView } from "../../src/server/commercial-member-view";
import {
  commercialPack,
  commercialPolicyVersion,
  commercialProducts,
} from "../../src/core/commercial-billing";
import { rarityRule } from "../../src/core/card-rarity";

const commercialTestUrl =
  process.env.COMMERCIAL_COLLECTION_TEST_DB || process.env.AUSTRALIAN_SALARY_TEST_DB;

test(
  "Commercial collection excludes historical beta holdings and preserves commercial custody, pagination, counts and permissions",
  { skip: !commercialTestUrl },
  async () => {
    const d = await commercialTestDatabase(commercialTestUrl);
    try {
      assert(
        d.native,
        "Real isolated PostgreSQL required for repository queries",
      );
      const sql = d.native;
      const state: any = initialMemberTestCredits();
      state.economy = {
        instances: {},
        players: {},
        packs: {},
        definitions: {},
        products: {},
      };
      const legacyIds: string[] = [];
      for (let i = 0; i < 25; i++) {
        const id = randomUUID(),
          player = randomUUID(),
          pack = randomUUID();
        legacyIds.push(id);
        const owner = i === 24 ? d.other : d.user;
        const sport = i === 23 ? "basketball" : "nfl";
        state.commerce.cards[id] = {
          owner,
          tier: "RARE",
          sport,
          reserved: null,
        };
        state.cards[id] = {
          owner,
          history: [{ to: owner, at: 1793877442000 + i }],
        };
        state.entitlements[pack] = {
          member: owner,
          status: i === 22 ? "ALLOCATED" : "OPENED",
        };
        state.economy.players[player] = {
          id: player,
          name: `Preserved ${String(i).padStart(2, "0")}`,
          sport,
          currentTeam: "HOU",
          position: "QB",
          status: "active",
          synthetic: false,
        };
        state.economy.instances[id] = {
          id,
          playerId: player,
          source: pack,
          rarity: "RARE",
          serial: i + 1,
          lifetimeCap: 5000,
        };
      }
      // Read-only projection fixture; no claim to exercise beta issuance guards.
      await d.pg.exec("alter table credits_sandbox.state disable trigger user");
      await d.q("insert into credits_sandbox.state values(true,0,$1)", [state]);
      await d.pg.exec("alter table credits_sandbox.state enable trigger user");
      const before = (
        await d.q(
          "select md5(document::text) h from credits_sandbox.state where id",
        )
      )[0].h;
      await sql`update commercial_billing.control set environment='acceptance',sales_enabled=true,issuance_enabled=true,policy_version=${commercialPolicyVersion},approvals=${sql.json(
        {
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
            ].map((key) => [key, "ISOLATED FIXTURE ONLY"]),
          ),
          validUntil: "2099-01-01T00:00:00Z",
          withdrawals: false,
          prizes: false,
          paidEntry: false,
          nba: false,
        },
      )}`;
      await sql`update commercial_billing.products set approved=true`;
      const scores: Record<string, number> = {};
      for (let i = 0; i < 10; i++) {
        const player = randomUUID();
        if (i % 4 !== 0) scores[player] = [-3, 0, 70, 104][i % 4];
        for (const rarity of [
          "RARE",
          "ELITE",
          "ULTRA_RARE",
          "LEGENDARY",
          "ICON",
        ])
          await sql`insert into commercial_billing.definitions(player_id,sport,rarity,lifetime_cap,approved,rights_reference,snapshot) values(${player},'nfl',${rarity},${rarityRule(rarity).lifetimeCap!},true,'ISOLATED ONLY',${sql.json({ name: `Commercial ${i}`, team: "Fixture", position: "QB", season: "ISOLATED", verifiedJerseyNumber: null, colour: "#123456", status: "active", synthetic: true })})`;
      }
      const ledger = new CommercialLedger(sql, "acceptance", {
        active: "test",
        values: { test: randomBytes(32) },
      });
      const authorize = async () => {};
      const token = "isolated-preserved-collection",
        product = commercialProducts[0];
      await ledger.accept(
        {
          key: createHash("sha256")
            .update("docked.fantasy\0" + token)
            .digest("hex"),
          account: "a".repeat(64),
          environment: "acceptance",
          product,
          state: "PURCHASED",
          paid: true,
          consumed: false,
          orderId: "GPA.ISOLATED-COLLECTION",
          grossCents: product.audCents,
          taxCents: null,
          refundedCents: 0,
          providerAt: new Date().toISOString(),
        },
        d.user,
        token,
        authorize,
      );
      const p = commercialPack("nfl", "STANDARD", 9);
      const buyNine = async () => {
        const bought = await ledger.buyPack(
          d.user,
          randomUUID(),
          {
            sport: "nfl",
            family: "STANDARD",
            size: 9,
            configurationHash: p.configurationHash,
            confirmed: true,
          },
          authorize,
        );
        await ledger.openPack(d.user, bought.id, authorize);
      };
      for (let i = 0; i < 3; i++) await buyNine();
      await sql`update commercial_billing.control set sales_enabled=false,issuance_enabled=false`;

      // Clean launch keeps historical beta allocations out of both commercial views.
      const old = new CommercialMemberView(ledger, d.user, authorize);
      assert.equal((await old.collection({ sport: "nfl" })).total, 27);
      const current = new CommercialMemberView(ledger, d.user, authorize, true);
      await d.pg.exec("set role docked_commercial_app");
      const first = await current.collection({ sport: "nfl", sort: "name" });
      if (process.env.DOCKED_COLLECTION_BENCHMARK_BASE) {
        const { pathToFileURL } = await import("node:url");
        const { CommercialMemberView: Baseline } = await import(
          pathToFileURL(process.env.DOCKED_COLLECTION_BENCHMARK_BASE).href
        );
        const baseline = new Baseline(ledger, d.user, authorize, true);
        const sample = { before: [] as number[], after: [] as number[] };
        for (let i = 0; i < 20; i++) {
          for (const side of i % 2
            ? (["before", "after"] as const)
            : (["after", "before"] as const)) {
            const start = performance.now();
            const result = await (
              side === "before" ? baseline : current
            ).collection({ sport: "nfl", sort: "name" });
            sample[side].push(
              Math.round((performance.now() - start) * 100) / 100,
            );
            assert.deepEqual(result, first);
          }
        }
        console.log("COLLECTION_PROFILE", JSON.stringify(sample));
      }
      assert.equal(first.total, 27);
      assert.equal(first.cards.length, 18);
      assert(first.next);
      const second = await current.collection({
        sport: "nfl",
        sort: "name",
        cursor: first.next,
      });
      const rankedView = new CommercialMemberView(
        ledger,
        d.user,
        authorize,
        true,
        false,
        () => scores,
      );
      const owned = [...first.cards, ...second.cards];
      const expected = owned
        .map((card) => scores[card.player_id] ?? null)
        .sort((a, b) =>
          a === null ? (b === null ? 0 : 1) : b === null ? -1 : b - a,
        );
      const rank = await rankedView.collection({
        sport: "nfl",
        sort: "average",
      });
      assert(rank.next);
      const nextRank = await rankedView.collection({
        sport: "nfl",
        sort: "average",
        cursor: rank.next,
      });
      const rankedCards = [...rank.cards, ...nextRank.cards];
      assert.equal(
        new Set(rankedCards.map((card) => card.id)).size,
        owned.length,
      );
      assert.deepEqual(
        rankedCards.map((card) => card.averageScore),
        expected,
      );
      const top = await rankedView.collection({
        sport: "nfl",
        average: "75",
        sort: "average",
      });
      assert.equal(
        top.filtered,
        expected.filter((score) => score !== null && score >= 75).length,
      );
      assert(top.cards.every((card) => (card.averageScore ?? 0) >= 75));
      assert.equal(
        (await current.collection({ sport: "nfl", average: "known" })).filtered,
        0,
      );
      assert.equal(second.cards.length, 9);
      assert.equal(second.next, null);
      const all = [...first.cards, ...second.cards];
      assert.equal(new Set(all.map((c) => c.id)).size, 27);
      assert.equal(all.filter((c) => c.inventory === "beta").length, 0);
      assert(
        all
          .filter((c) => c.inventory === "beta")
          .every((c) => c.tradeable === false && c.season === "LIFETIME TEST"),
      );
      assert(
        !all.some((c) =>
          [legacyIds[22], legacyIds[23], legacyIds[24]].includes(c.id),
        ),
      );
      assert.equal(
        (
          await current.collection({
            sport: "nfl",
            search: "Preserved",
            team: "HOU",
          })
        ).filtered,
        0,
      );
      assert.equal((await current.collection({ sport: "afl" })).total, 0);
      assert.equal(
        (
          await new CommercialMemberView(
            ledger,
            d.other,
            authorize,
            true,
          ).collection({ sport: "nfl" })
        ).total,
        0,
      );
      await assert.rejects(
        current.collection({ sport: "basketball" }),
        /Sport unavailable/,
      );
      await assert.rejects(
        new CommercialMemberView(ledger, d.other, authorize, true).collection({
          sport: "nfl",
          sort: "name",
          cursor: first.next,
        }),
      );
      await d.pg.exec("reset role");
      assert.equal(
        (
          await d.q(
            "select md5(document::text) h from credits_sandbox.state where id",
          )
        )[0].h,
        before,
      );
      await sql`insert into public.profiles(id,country,state,age_attested,accepted_version) values(${d.user},'AU','NSW',true,'synthetic-collection') on conflict(id) do nothing`;
      await d.asUser(d.user);
      const record = (
        await d.q("select commercial_billing.member_record('nfl') r")
      )[0].r;
      assert.equal(record.total, 27);
      assert.equal(
        Object.values<number>(record.counts).reduce((n, count) => n + count, 0),
        27,
      );
      for (const role of [
        "anon",
        "authenticated",
        "service_role",
        "docked_app",
        "docked_beta_app",
      ])
        assert.equal(
          (
            await d.q(
              "select has_function_privilege($1,'commercial_billing.preserved_collection_rows(uuid,text)','execute') allowed",
              [role],
            )
          )[0].allowed,
          false,
        );
      // A later legitimate acquisition invalidates the old cursor without exposing beta assets.
      await sql`update commercial_billing.control set sales_enabled=true,issuance_enabled=true`;
      await buyNine();
      const stale = await current.collection({
        sport: "nfl",
        sort: "name",
        cursor: first.next,
      });
      assert.equal(stale.changed, true);
      assert.deepEqual(stale.cards, []);
      assert.equal((await current.collection({ sport: "nfl" })).total, 36);
      assert.equal(
        (
          await new CommercialMemberView(
            ledger,
            d.other,
            authorize,
            true,
          ).collection({ sport: "nfl" })
        ).total,
        0,
      );
    } finally {
      await d.pg.close();
    }
  },
);
