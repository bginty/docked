import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { multiSportDatabase } from "../fixtures/multi-sport-db";
import { CommercialMarketLedger } from "../../src/server/commercial-market-ledger";
import { CommercialMarketView } from "../../src/server/commercial-market-view";
import { CommercialMemberView } from "../../src/server/commercial-member-view";
import {
  commercialPack,
  commercialProducts,
  commercialPolicyVersion,
} from "../../src/core/commercial-billing";
import { rarityRule } from "../../src/core/card-rarity";
import { saleFeePolicy } from "../../src/core/credits-policy";
import { commercialMarketBrowser } from "../../scripts/commercial-market-browser";

test(
  "Commercial marketplace: native PostgreSQL races, reviewed terms, session/privacy gates, atomic receipts and emergency closure",
  { skip: !process.env.AUSTRALIAN_SALARY_TEST_DB },
  async (t) => {
    const d = await multiSportDatabase();
    let sql: Sql | undefined;
    try {
      assert(d.native);
      const native = d.native;
      // multiSportDatabase applies the complete migration sequence once.
      await native`update commercial_billing.market_modes set listings=true,purchases=true,swaps=true`;
      const url = new URL(process.env.AUSTRALIAN_SALARY_TEST_DB!);
      url.pathname =
        "/" + (await native`select current_database() name`)[0].name;
      sql = postgres(url.href, { max: 12, onnotice: () => {} });
      const third = randomUUID(),
        thirdSession = randomUUID();
      await native`insert into auth.users(id,email_confirmed_at) values(${third},now())`;
      await native`insert into auth.sessions(id,user_id) values(${thirdSession},${third})`;
      const members = [d.user, d.other, third],
        sessions = { ...d.sessions, [third]: thirdSession },
        profiles: Record<string, string> = {};
      const unfunded = [randomUUID(), randomUUID()];
      for (const member of unfunded) {
        const session = randomUUID();
        await native`insert into auth.users(id,email_confirmed_at) values(${member},now())`;
        await native`insert into auth.sessions(id,user_id) values(${session},${member})`;
        sessions[member] = session;
      }
      const version = "isolated-commercial-market-v1";
      await native`insert into private.region_policies(country,state,version,effective_from,effective_to,review_at,approved,minimum_age,evidence) values('AU','NSW',${version},'2020-01-01','2100-01-01','2100-01-01',true,18,'ISOLATED FIXTURE ONLY')`;
      for (const [i, u] of [...members, ...unfunded].entries()) {
        await native`update auth.users set phone=${"6140000000" + (i + 1)},phone_confirmed_at=now() where id=${u}`;
        await native`insert into public.profiles(id,country,state,age_attested,accepted_version)values(${u},'AU','NSW',true,${version})`;
        await native`insert into private.consent_events(user_id,purpose,granted,version,actor)values(${u},'privacy',true,${version},'isolated fixture')`;
        profiles[u] = (
          await native`insert into private.social_profiles(user_id,handle,display_name,visibility)values(${u},${"qa" + u.replaceAll("-", "").slice(0, 16)},'Synthetic member','members')returning id`
        )[0].id;
      }
      await native`update commercial_billing.control set environment='acceptance',sales_enabled=true,issuance_enabled=true,transfers_enabled=true,policy_version=${commercialPolicyVersion},approvals=${native.json({ ...Object.fromEntries(["owner", "legal", "googlePlay", "privacy", "retention", "refundRecovery", "playerRights", "supplyReconciliation"].map((k) => [k, "ISOLATED FIXTURE ONLY"])), validUntil: "2099-01-01T00:00:00Z", withdrawals: false, prizes: false, paidEntry: false, nba: false })}`;
      await native`update commercial_billing.products set approved=true`;
      for (let n = 0; n < 12; n++) {
        const player = randomUUID();
        for (const rarity of [
          "RARE",
          "ELITE",
          "ULTRA_RARE",
          "LEGENDARY",
          "ICON",
        ])
          await native`insert into commercial_billing.definitions(player_id,sport,rarity,lifetime_cap,approved,rights_reference,snapshot)values(${player},'nfl',${rarity},${rarityRule(rarity).lifetimeCap!},true,'ISOLATED FIXTURE ONLY',${native.json({ name: "Synthetic " + n, team: "TEST", position: "QB", season: "ISOLATED", verifiedJerseyNumber: null, colour: "#123456", status: "active", synthetic: true })})`;
      }
      const ledger = new CommercialMarketLedger(sql, "acceptance", {
        active: "local",
        values: { local: randomBytes(32) },
      });
      const access = (u: string, tradingEnabled = true) => ({
        tradingEnabled,
        actor: async (tx: Sql) => {
          await tx`set local role docked_commercial_app`;
          await tx`select set_config('request.jwt.claim.sub',${u},true),set_config('request.jwt.claims',${JSON.stringify({ sub: u, session_id: sessions[u], aal: "aal1" })},true)`;
        },
        party: async (tx: Sql, target: string) => {
          assert.equal(
            (
              await tx`select commercial_billing.market_party_allowed(${u}::uuid,${target}::uuid,${version},${version}) allowed`
            )[0].allowed,
            true,
            "Party eligibility denied",
          );
        },
      });
      const command = (
        u: string,
        c: Record<string, unknown>,
        request = randomUUID(),
        enabled = true,
      ) => ledger.command(u, { request, command: c }, access(u, enabled));
      const view = (u: string) =>
        new CommercialMarketView(
          ledger,
          u,
          access(u).actor,
          { terms: version, privacy: version },
          true,
        );
      for (const u of members) {
        const token = "isolated-market-" + u,
          p = commercialProducts[0];
        await ledger.accept(
          {
            key: createHash("sha256")
              .update("docked.fantasy\0" + token)
              .digest("hex"),
            account: "a".repeat(64),
            environment: "acceptance",
            product: p,
            state: "PURCHASED",
            paid: true,
            consumed: false,
            orderId: "GPA.ISOLATED." + u,
            grossCents: p.audCents,
            taxCents: null,
            refundedCents: 0,
            providerAt: new Date().toISOString(),
          },
          u,
          token,
          async () => {},
        );
      }
      const offer = commercialPack("nfl", "STANDARD", 9),
        pack = await ledger.buyPack(
          d.user,
          randomUUID(),
          {
            sport: "nfl",
            family: "STANDARD",
            size: 9,
            configurationHash: offer.configurationHash,
            confirmed: true,
          },
          async () => {},
        );
      const opened = await ledger.openPack(d.user, pack.id, async () => {});
      assert.equal(opened.cards.length, 9);
      const request = randomUUID(),
        list = {
          kind: "list",
          card: opened.cards[0].id,
          price: 1000,
          preference: "sell",
        };
      const results = await Promise.all(
        Array.from({ length: 20 }, () => command(d.user, list, request)),
      );
      assert(results.every((r) => r.listing === results[0].listing));
      const listing = results[0].listing;
      assert.equal(
        (
          await native`select count(*)::int n from commercial_billing.audit where action='market-request' and reference=${"market:" + request}`
        )[0].n,
        1,
      );
      await assert.rejects(
        command(d.user, { ...list, price: 2000 }, request),
        /different listing details/,
      );
      await assert.rejects(
        command(d.other, { kind: "cancel-listing", listing }),
        /Only the seller/,
      );
      await assert.rejects(
        command(d.other, {
          kind: "reprice-listing",
          listing,
          price: 1,
          expectedRevision: 1,
        }),
        /Only the seller/,
      );
      await assert.rejects(
        command(d.user, { kind: "review-buy", listing }),
        /no longer available/,
      );
      const stale = await command(d.other, { kind: "review-buy", listing });
      await command(d.user, {
        kind: "reprice-listing",
        listing,
        price: 1100,
        expectedRevision: 1,
      });
      const buy = (review: any) => ({
        kind: "buy",
        listing,
        review: review.review,
        expectedPrice: review.price,
        policy: review.policy,
        confirmed: true,
      });
      await assert.rejects(command(d.other, buy(stale)), /changed or expired/);
      assert.equal((await ledger.wallet(d.other)).balance, 4900);
      await native`insert into private.social_blocks(actor_id,target_id) values(${profiles[d.user]},${profiles[d.other]})`;
      assert.equal((await view(d.other).read({ sport: "nfl" })).total, 0);
      await assert.rejects(
        command(d.other, { kind: "review-buy", listing }),
        /Party eligibility/,
      );
      await native`delete from private.social_blocks where actor_id=${profiles[d.user]}`;
      await native`update auth.users set phone_confirmed_at=null where id=${d.user}`;
      await assert.rejects(
        command(d.other, { kind: "review-buy", listing }),
        /Party eligibility/,
      );
      await native`update auth.users set phone_confirmed_at=now() where id=${d.user}`;
      const timedReview = await command(d.other, {
        kind: "review-buy",
        listing,
      });
      try {
        t.mock.timers.enable({ apis: ["Date"], now: timedReview.expires });
        await assert.rejects(
          command(d.other, buy(timedReview)),
          /changed or expired/,
        );
      } finally {
        t.mock.timers.reset();
      }
      await assert.rejects(
        command(third, buy(timedReview)),
        /changed or expired/,
      );
      assert.equal((await ledger.wallet(d.other)).balance, 4900);
      const reviews = await Promise.all([
        command(d.other, { kind: "review-buy", listing }),
        command(third, { kind: "review-buy", listing }),
      ]);
      assert(
        reviews.every(
          (r) => r.policy === saleFeePolicy && r.fee === 55 && r.net === 1045,
        ),
      );
      const requests = [randomUUID(), randomUUID()];
      const race = await Promise.allSettled([
        command(d.other, buy(reviews[0]), requests[0]),
        command(third, buy(reviews[1]), requests[1]),
      ]);
      assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
      const winner = race[0].status === "fulfilled" ? 0 : 1,
        buyer = winner === 0 ? d.other : third;
      const result = (race[winner] as PromiseFulfilledResult<any>).value;
      assert.equal(result.receipt.cardSnapshot.id, opened.cards[0].id);
      assert.equal(result.receipt.price, 1100);
      assert.equal((await ledger.wallet(buyer)).balance, 3800);
      assert.equal((await ledger.wallet(d.user)).balance, 5245);
      assert.equal(
        (
          await native`select owner_id from commercial_billing.cards where id=${opened.cards[0].id}`
        )[0].owner_id,
        buyer,
      );
      assert.equal(
        (
          await native`select count(*)::int n from commercial_billing.ownership_events where reference=${"sale:" + listing}`
        )[0].n,
        1,
      );
      assert.equal(
        (await view(buyer).read({ sport: "nfl", tab: "activity" })).activity[0]
          .reference,
        "sale:" + listing,
      );
      const outsider = buyer === d.other ? third : d.other;
      assert.equal(
        (
          await view(outsider).read({
            sport: "nfl",
            tab: "activity",
            sale: listing,
          })
        ).activity.length,
        0,
      );
      await assert.rejects(
        native`update commercial_billing.listings set price=1 where id=${listing}`,
        /history immutable/,
      );
      const second = await command(d.user, {
        ...list,
        card: opened.cards[1].id,
      });
      // A member-bound cursor must never survive listing repricing, nor be
      // accepted for a different account or activity filter.
      const extraListing = await command(d.user, {
        ...list,
        card: opened.cards[3].id,
        price: 2000,
      });
      const pageQuery = { sport: "nfl", tab: "listings", limit: 1 };
      const pageOne = await view(d.user).read(pageQuery);
      assert(pageOne.next);
      const pageTwo = await view(d.user).read({
        ...pageQuery,
        cursor: pageOne.next,
      });
      assert.equal(pageTwo.rows.length, 1);
      assert.notEqual(pageTwo.rows[0].id, pageOne.rows[0].id);
      await assert.rejects(
        view(d.other).read({ ...pageQuery, cursor: pageOne.next }),
      );
      await command(d.user, {
        kind: "reprice-listing",
        listing: extraListing.listing,
        price: 2100,
        expectedRevision: 1,
      });
      await assert.rejects(
        view(d.user).read({ ...pageQuery, cursor: pageOne.next }),
        /refresh the first page/,
      );
      assert.equal(
        (
          await view(d.user).read({
            sport: "nfl",
            sell: opened.cards[1].id,
            tab: "listings",
          })
        ).inventory[0].listingId,
        second.listing,
      );
      assert.equal(
        (
          await view(d.other).read({
            sport: "nfl",
            sell: opened.cards[1].id,
            tab: "listings",
          })
        ).inventory.length,
        0,
      );
      await native`update commercial_billing.control set transfers_enabled=false`;
      assert.deepEqual(
        await command(buyer, buy(reviews[winner]), requests[winner], false),
        result,
      );
      await assert.rejects(
        command(
          d.user,
          { ...list, card: opened.cards[2].id },
          randomUUID(),
          false,
        ),
        /temporarily unavailable/,
      );
      const cancelled = await command(
        d.user,
        {
          kind: "cancel-listing",
          listing: second.listing,
          expectedRevision: 1,
        },
        randomUUID(),
        false,
      );
      assert.equal(cancelled.status, "CANCELLED");
      assert.equal(
        (
          await view(d.user).read({
            sport: "nfl",
            tab: "activity",
            activityType: "cancellation",
          })
        ).activity.length,
        1,
      );
      const [accounting] =
        await native`select count(*)::int n from(select journal from commercial_billing.lines group by journal having sum(amount)<>0)x`;
      assert.equal(accounting.n, 0);
      await assert.rejects(
        native`update commercial_billing.audit set details='{}' where action='market-request'`,
        /immutable/i,
      );
      const [grants] =
        await native`select has_function_privilege('authenticated','commercial_billing.market_party_allowed(uuid,uuid,text,text)','execute') allowed`;
      assert.equal(grants.allowed, false);
      assert.equal(
        (await native`select count(*)::int n from commercial_billing.cards`)[0]
          .n,
        9,
      );
      if (process.env.DOCKED_MARKET_BROWSER === "true") {
        await native`update commercial_billing.control set transfers_enabled=true`;
        const browserListing = await command(d.user, {
          ...list,
          card: opened.cards[2].id,
        });
        await commercialMarketBrowser(
          ledger,
          d.user,
          outsider,
          access,
          version,
          browserListing.listing,
          opened.cards[4].id,
        );
      }
      await native`update commercial_billing.control set transfers_enabled=true`;
      const target = await command(d.user, {
        ...list,
        card: opened.cards[8].id,
      });
      const proposal = {
        kind: "offer-swap",
        offered: opened.cards[0].id,
        requested: opened.cards[8].id,
        fee: 0,
      };
      const first = await command(buyer, proposal);
      await assert.rejects(
        command(buyer, { ...list, card: opened.cards[0].id }),
        /reserved/i,
      );
      assert.equal(
        (await view(d.user).read({ sport: "nfl", tab: "swaps" })).swaps?.[0]
          .received.id,
        opened.cards[0].id,
      );
      const before = (await ledger.wallet(buyer)).balance;
      await command(d.user, { kind: "decline-swap", offer: first.offer });
      assert.equal((await ledger.wallet(buyer)).balance, before);
      const seed = await command(buyer, proposal);
      const counter = await command(d.user, {
        kind: "offer-swap",
        parent: seed.offer,
        offered: opened.cards[7].id,
        requested: opened.cards[0].id,
        fee: 0,
      });
      await assert.rejects(
        command(d.user, { kind: "accept-swap", offer: seed.offer, fee: 0 }),
        /no longer open/,
      );
      await command(d.user, { kind: "cancel-swap", offer: counter.offer });
      const [expired] =
        await native`insert into commercial_billing.card_swaps(maker,taker,offered,requested,expires) values(${buyer},${d.user},${opened.cards[0].id},${opened.cards[8].id},now()-interval '1 second') returning id`;
      await assert.rejects(
        command(d.user, { kind: "accept-swap", offer: expired.id, fee: 0 }),
        /no longer open/,
      );
      assert.equal((await ledger.wallet(buyer)).balance, before);
      const secondOffer = await command(buyer, proposal);
      const accept = { kind: "accept-swap", offer: secondOffer.offer, fee: 0 },
        same = randomUUID();
      const both = await Promise.all([
        command(d.user, accept, same),
        command(d.user, accept, same),
      ]);
      assert.deepEqual(both[0], both[1]);
      assert.equal((await ledger.wallet(buyer)).balance, before);
      assert.equal(
        (
          await native`select count(*)::int n from commercial_billing.ownership_events where reference=${"swap:" + secondOffer.offer}`
        )[0].n,
        2,
      );
      assert.equal(
        (
          await native`select state from commercial_billing.listings where id=${target.listing}`
        )[0].state,
        "CANCELLED",
      );
      assert.equal(
        (await native`select count(*)::int n from commercial_billing.cards`)[0]
          .n,
        9,
      );
      const [fees] =
        await native`select count(*)::int n from commercial_billing.journals where id=${"swap:" + secondOffer.offer}`;
      assert.equal(fees.n, 0);
      assert.equal(
        (
          await native`select count(*)::int n from commercial_billing.market_outbox where reference=${"swap:" + secondOffer.offer + ":COMPLETED"}`
        )[0].n,
        2,
      );
      const sellerLot =
        await native`select source from commercial_billing.lots where source like 'closed-loop-v1:%'`;
      assert(
        sellerLot.length > 0 &&
          sellerLot.every((x) => !x.source.startsWith("sale:")),
      );
      // Real independent transactions race on the same copy. The losing side
      // must leave no fee, debit or second custody event behind.
      const requesterCard = async () => {
        const [row] =
          await native`select c.id from commercial_billing.cards c where c.owner_id=${buyer}
          and not c.locked and not exists(select 1 from commercial_billing.listings l where l.card=c.id and state='OPEN')
          and not exists(select 1 from commercial_billing.card_swaps s where s.offered=c.id and state='OPEN')
          order by c.id limit 1`;
        assert(row);
        return row.id;
      };
      const cancelTarget = opened.cards[5].id;
      await command(d.user, { ...list, card: cancelTarget });
      const cancelRace = await command(buyer, {
        kind: "offer-swap",
        offered: await requesterCard(),
        requested: cancelTarget,
        fee: 0,
      });
      const beforeCancel = (await ledger.wallet(buyer)).balance;
      const resolutions = await Promise.allSettled([
        command(d.user, {
          kind: "accept-swap",
          offer: cancelRace.offer,
          fee: 0,
        }),
        command(buyer, { kind: "cancel-swap", offer: cancelRace.offer }),
      ]);
      assert.equal(
        resolutions.filter((r) => r.status === "fulfilled").length,
        1,
      );
      const accepted = resolutions[0].status === "fulfilled";
      assert.equal(
        (await ledger.wallet(buyer)).balance,
        beforeCancel,
      );
      assert.equal(
        (
          await native`select count(*)::int n from commercial_billing.ownership_events where reference=${"swap:" + cancelRace.offer}`
        )[0].n,
        accepted ? 2 : 0,
      );
      const contested = opened.cards[6].id;
      const inSale = await command(d.user, {
        ...list,
        card: contested,
        price: 200,
      });
      const bid = await command(buyer, {
        kind: "offer-swap",
        offered: await requesterCard(),
        requested: contested,
        fee: 0,
      });
      // A custody lock acquired after the proposal prevents completion.
      await native`update commercial_billing.cards set locked=true where id=${contested}`;
      await assert.rejects(
        command(d.user, { kind: "accept-swap", offer: bid.offer, fee: 0 }),
        /availability changed/,
      );
      await native`update commercial_billing.cards set locked=false where id=${contested}`;
      const quote = await command(outsider, {
        kind: "review-buy",
        listing: inSale.listing,
      });
      const startingBuyer = (await ledger.wallet(outsider)).balance,
        startingMaker = (await ledger.wallet(buyer)).balance;
      const attempts = await Promise.allSettled([
        command(outsider, buy(quote)),
        command(d.user, { kind: "accept-swap", offer: bid.offer, fee: 0 }),
      ]);
      assert.equal(attempts.filter((r) => r.status === "fulfilled").length, 1);
      const purchased = attempts[0].status === "fulfilled";
      assert.equal(
        (await ledger.wallet(outsider)).balance,
        startingBuyer - (purchased ? 200 : 0),
      );
      assert.equal(
        (await ledger.wallet(buyer)).balance,
        startingMaker,
      );
      assert.equal(
        (
          await native`select owner_id from commercial_billing.cards where id=${contested}`
        )[0].owner_id,
        purchased ? outsider : buyer,
      );
      assert.equal(
        (
          await native`select count(*)::int n from commercial_billing.ownership_events where reference=${"sale:" + inSale.listing}`
        )[0].n,
        purchased ? 1 : 0,
      );
      assert.equal(
        (
          await native`select count(*)::int n from commercial_billing.ownership_events where reference=${"swap:" + bid.offer}`
        )[0].n,
        purchased ? 0 : 2,
      );
      assert.equal(
        (
          await native`select count(*)::int n from(select journal from commercial_billing.lines group by journal having sum(amount)<>0)x`
        )[0].n,
        0,
      );
      await native`update commercial_billing.market_modes set purchases=false,swaps=false,listings=false`;
      const pausedView = new CommercialMarketView(
        ledger,
        buyer,
        access(buyer).actor,
        { terms: version, privacy: version },
        false,
      );
      const pausedHistory = await pausedView.read({
        sport: "nfl",
        tab: "swaps",
      });
      assert.equal(pausedHistory.offersEnabled, false);
      assert(
        pausedHistory.swaps?.some(
          (s) => s.id === secondOffer.offer && s.status === "COMPLETED",
        ),
      );
      assert(pausedHistory.marketUpdate);
      const receipts =
        await native`select recipient from commercial_billing.market_outbox where reference=${pausedHistory.marketUpdate.reference}`;
      assert(receipts.some((r) => r.recipient === buyer));
      await native`update commercial_billing.market_modes set purchases=true,swaps=true,listings=true`;
      const [source] =
        await native`select key from commercial_billing.receipts where member_id=${d.user}`;
      await native`update commercial_billing.receipts set state='REVIEW' where key=${source.key}`;
      await assert.rejects(
        command(d.user, { ...list, card: opened.cards[4].id }),
        /Only an owned, opened commercial card/,
      );
      assert.equal(
        (await native`select count(*)::int n from commercial_billing.cards`)[0]
          .n,
        9,
      );
      await t.test(
        "opened promotional cards sell and swap without creating credits or copies",
        async () => {
          const owner = randomUUID(),
            session = randomUUID();
          await native`insert into auth.users(id,email_confirmed_at) values(${owner},now())`;
          await native`insert into auth.sessions(id,user_id) values(${session},${owner})`;
          await native`insert into public.profiles(id,country,state,age_attested,accepted_version) values(${owner},'AU','NSW',true,${version})`;
          await native`insert into private.roles(user_id,role) values(${owner},'owner')`;
          const sellerStart = (await ledger.wallet(d.user)).balance;
          const buyerStart = (await ledger.wallet(buyer)).balance;
          const product = commercialPack("nfl", "STANDARD", 3);
          const awardFor = (recipient: string) => ledger.awardPacks(
            owner,
            {
              request: randomUUID(),
              member: recipient,
              reason: "PROMOTION",
              reference: "Synthetic launch promotion",
              confirmed: true,
              lines: [
                {
                  sport: "nfl",
                  family: "STANDARD",
                  size: 3,
                  quantity: 1,
                  configurationHash: product.configurationHash,
                },
              ],
            },
            async (tx) => {
              await tx`set local role docked_commercial_app`;
              await tx`select set_config('request.jwt.claim.sub',${owner},true),set_config('request.jwt.claims',${JSON.stringify({ sub: owner, session_id: session, aal: "aal2" })},true)`;
            },
            { terms: version, privacy: version },
          );
          // Both members own a promotional card and have never purchased credits.
          const freeCards: string[] = [];
          for (const member of unfunded) {
            const freeAward = await awardFor(member);
            const opened = await ledger.openPack(member, freeAward.packs[0].id, async () => {});
            freeCards.push(opened.cards[0].id);
            assert.equal((await ledger.wallet(member)).balance, 0);
          }
          const [maker, recipient] = unfunded;
          await command(recipient, { ...list, card: freeCards[1], price: 100 });
          const proposal = { kind: "offer-swap", offered: freeCards[0], requested: freeCards[1], fee: 0 };
          await assert.rejects(command(maker, { ...proposal, fee: 50 }));
          await assert.rejects(
            native`insert into commercial_billing.journals(id,unit,actor,reason)
              values(${"swap:" + randomUUID()},'CREDITS',${maker},'Obsolete fee request')`,
            (error: { constraint_name?: string }) => error.constraint_name === "no_new_swap_charge",
          );
          const freeOffer = await command(maker, proposal);
          const exchange = await command(recipient, { kind: "accept-swap", offer: freeOffer.offer, fee: 0 });
          assert.equal(exchange.fee, 0);
          assert.equal(exchange.status, "COMPLETED");
          for (const member of unfunded) assert.equal((await ledger.wallet(member)).balance, 0);
          const [freeReceipt] = await native`select
            (select count(*)::int from commercial_billing.journals where id=${exchange.reference}) journals,
            (select count(*)::int from commercial_billing.ownership_events where reference=${exchange.reference}) transfers,
            (select owner_id from commercial_billing.cards where id=${freeCards[0]}) first_owner,
            (select owner_id from commercial_billing.cards where id=${freeCards[1]}) second_owner`;
          assert.deepEqual({ ...freeReceipt }, { journals: 0, transfers: 2, first_owner: recipient, second_owner: maker });

          const award = await awardFor(d.user);
          const packId = award.packs[0].id;
          const copies = () =>
            native`select id,definition,serial from commercial_billing.cards where pack=${packId} order by id`;
          const original = await copies();
          assert.equal(original.length, 3);
          const [sold, exchanged] = original;
          const listingCommand = {
            kind: "list",
            card: sold.id,
            price: 100,
            preference: "sell",
          };
          await assert.rejects(
            command(d.user, listingCommand),
            /owned, opened/,
          );
          await ledger.openPack(d.user, packId, async () => {});
          assert.equal((await ledger.wallet(d.user)).balance, sellerStart);
          await assert.rejects(command(buyer, listingCommand), /owned, opened/);
          const promo = await command(d.user, listingCommand);
          const review = await command(buyer, {
            kind: "review-buy",
            listing: promo.listing,
          });
          const sale = await command(buyer, {
            ...buy(review),
            listing: promo.listing,
          });
          assert.equal(sale.receipt.fee, 5);
          assert.equal(sale.receipt.net, 95);
          assert.equal((await ledger.wallet(buyer)).balance, buyerStart - 100);
          assert.equal((await ledger.wallet(d.user)).balance, sellerStart + 95);
          const proceeds =
            await native`select l.remaining::int credits,r.member_id payer
          from commercial_billing.lots l join commercial_billing.receipts r on r.key=l.receipt
          where l.member_id=${d.user} and l.source like ${"closed-loop-v1:" + promo.listing + ":%"}`;
          assert.equal(
            proceeds.reduce((total, lot) => total + lot.credits, 0),
            95,
          );
          assert(proceeds.every((lot) => lot.payer === buyer));
          await command(d.user, { ...listingCommand, card: exchanged.id });
          const swap = await command(buyer, {
            kind: "offer-swap",
            offered: sold.id,
            requested: exchanged.id,
            fee: 0,
          });
          await command(d.user, {
            kind: "accept-swap",
            offer: swap.offer,
            fee: 0,
          });
          assert.equal((await ledger.wallet(buyer)).balance, buyerStart - 100);
          assert.equal((await ledger.wallet(d.user)).balance, sellerStart + 95);
          const owners =
            await native`select id,owner_id from commercial_billing.cards where pack=${packId}`;
          assert.equal(
            owners.find((card) => card.id === sold.id)?.owner_id,
            d.user,
          );
          assert.equal(
            owners.find((card) => card.id === exchanged.id)?.owner_id,
            buyer,
          );
          assert.deepEqual(await copies(), original);
          const sellerWallet = await ledger.wallet(d.user);
          const [backing] = await native`select r.key, sum(l.remaining)::int proceeds
            from commercial_billing.lots l join commercial_billing.receipts r on r.key=l.receipt
            where l.member_id=${d.user} and r.member_id=${buyer}
              and l.source like 'closed-loop-v1:%' and r.state='PURCHASED'
            group by r.key`;
          assert(backing.proceeds >= 95);
          const productBought = commercialProducts[0];
          const token = "isolated-market-" + buyer;
          await ledger.accept({
            key: backing.key, account: "a".repeat(64), environment: "acceptance",
            product: productBought, state: "REVOKED", paid: true, consumed: true,
            orderId: "GPA.ISOLATED." + buyer, grossCents: productBought.audCents,
            taxCents: null, refundedCents: productBought.audCents,
            providerAt: new Date().toISOString(),
          }, buyer, token, async () => {});
          const afterRefund = await ledger.wallet(d.user);
          assert.equal(afterRefund.balance, sellerWallet.balance);
          assert.equal(afterRefund.spendable, sellerWallet.spendable - backing.proceeds);
          assert.equal(afterRefund.held, sellerWallet.held + backing.proceeds);
          const shop = new CommercialMemberView(ledger, d.user, async () => {});
          assert.equal((await shop.packs()).wallet.spendable, afterRefund.spendable);
          assert.deepEqual(await copies(), original);
        },
      );
      await native`update auth.sessions set not_after=now()-interval '1 second' where id=${sessions[d.user]}`;
      await sql.begin(async (raw) => {
        const tx = raw as unknown as Sql;
        await access(d.user).actor(tx);
        await assert.rejects(
          access(d.user).party(tx, d.user),
          /Party eligibility/,
        );
      });
    } finally {
      await sql?.end();
      await d.pg.close();
    }
  },
);
