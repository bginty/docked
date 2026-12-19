import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { commercialTestDatabase } from "../fixtures/commercial-test-db";
import { CommercialMarketLedger } from "../../src/server/commercial-market-ledger";
import { readConversations, writeConversation } from "../../src/server/market-conversation";
import { conversationInput } from "../../src/core/market-conversation";
import { CommercialMarketView } from "../../src/server/commercial-market-view";
import { CommercialMemberView } from "../../src/server/commercial-member-view";
import {
  commercialPack,
  commercialProducts,
  commercialPolicyVersion,
  purchaserMarketTerms,
  standingMarketplaceTrading,
} from "../../src/core/commercial-billing";
import { rarityRule } from "../../src/core/card-rarity";
import { commercialSaleFeePolicy as saleFeePolicy } from "../../src/core/credits-policy";
import { commercialMarketBrowser } from "../../scripts/commercial-market-browser";

const commercialTestUrl =
  process.env.COMMERCIAL_MARKET_TEST_DB || process.env.AUSTRALIAN_SALARY_TEST_DB;

test(
  "Commercial marketplace: native PostgreSQL races, reviewed terms, session/privacy gates, atomic receipts and emergency closure",
  { skip: !commercialTestUrl },
  async (t) => {
    // The focused offer test uses the released marketplace schema. The later cash
    // review migrations require a separately provisioned payout environment.
    const d = process.env.DOCKED_PRIVATE_MARKET_BROWSER === "true" || process.env.DOCKED_MARKET_CHAT_TEST === "true"
      ? await commercialTestDatabase(commercialTestUrl,
          (file) => file < "20261205035005" || file.endsWith("_sport_daily_core_claims.sql") || file.endsWith("_market_offer_phone_alerts.sql") || file.endsWith("_swap_participant_chat.sql") || file.endsWith("_market_chat_alerts.sql"))
      : await commercialTestDatabase(commercialTestUrl);
    let sql: Sql | undefined;
    try {
      assert(d.native);
      const native = d.native;
      // multiSportDatabase applies the complete migration sequence once.
      await native`update commercial_billing.market_modes set listings=true,purchases=true,swaps=true`;
      const url = new URL(commercialTestUrl!);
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
      const fundMember = async (u: string, suffix = "") => {
        const token = "isolated-market-" + u + suffix,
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
            orderId: "GPA.ISOLATED." + u + suffix,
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
      for (const u of members) await fundMember(u);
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
      await native`update commercial_billing.control set approvals=approvals || '{"validUntil":"2000-01-01T00:00:00Z"}'::jsonb`;
      await assert.rejects(command(d.user, list), /approval expired/i);
      await native`update commercial_billing.control set approvals=approvals || ${native.json({
        marketplaceTrading: standingMarketplaceTrading,
        marketplaceTerms: "superseded-terms",
      })}`;
      await assert.rejects(command(d.user, list), /trading approval pending/i);
      await native`update commercial_billing.control set approvals=approvals || ${native.json({ marketplaceTerms: purchaserMarketTerms })}`;
      assert.equal((await view(unfunded[0]).read({ sport: "nfl" })).purchaseRequired, true);
      const results = await Promise.all(
        Array.from({ length: 20 }, () => command(d.user, list, request)),
      );
      assert(results.every((r) => r.listing === results[0].listing));
      const listing = results[0].listing;
      const saleSeller = async () =>
        (await view(d.other).read({ sport: "nfl", listing })).rows[0].seller;
      assert.equal(await saleSeller(), "@qa" + d.user.replaceAll("-", "").slice(0, 16));
      await native`update private.social_profiles set handle='renamed_seller' where id=${profiles[d.user]}`;
      assert.equal(await saleSeller(), "@renamed_seller");
      await native`update private.social_profiles set visibility='private' where id=${profiles[d.user]}`;
      // Privacy hides the renamed handle behind the selected brand.
      const privateSeller = await saleSeller();
      const dynasty = process.env.NEXT_PUBLIC_CUSTOMER_BRAND === "dynasty-deck" ||
        process.env.NEXT_PUBLIC_DYNASTY_DECK_PREVIEW === "true";
      assert.equal(privateSeller, dynasty ? "Dynasty Deck member" : "Docked member");
      assert.doesNotMatch(privateSeller, /renamed_seller|@/);
      await native`update private.social_profiles set visibility='members' where id=${profiles[d.user]}`;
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
        fee: 50,
      };
      const first = await command(buyer, proposal);
      const swapRoom = (user: string, offer: string) => ledger.sql.begin(async (raw) => {
        const tx = raw as unknown as Sql;
        await access(user).actor(tx);
        return (await writeConversation(tx, user, "acceptance", {kind:"swap-chat", offer}, access(user).party)).room;
      });
      let originalRoom: string | undefined;
      if (process.env.DOCKED_MARKET_CONVERSATIONS === "true") {
        originalRoom = await swapRoom(d.user, first.offer);
        assert.ok(originalRoom);
        assert.equal(await swapRoom(buyer, first.offer), originalRoom);
        await assert.rejects(swapRoom(outsider, first.offer), /unavailable/i);
        await assert.rejects(ledger.sql.begin(async (raw) => {
          const tx = raw as unknown as Sql;
          await access(outsider).actor(tx);
          await readConversations(tx, outsider, {terms:version,privacy:version}, originalRoom);
        }), /unavailable/i);
      }
      await assert.rejects(command(buyer, { kind: "accept-swap", offer: first.offer, fee: 50 }), /only the recipient/i);
      await assert.rejects(command(outsider, { kind: "accept-swap", offer: first.offer, fee: 50 }));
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
        fee: 50,
      });
      await assert.rejects(command(d.user, { kind: "accept-swap", offer: counter.offer, fee: 50 }), /only the recipient/i);
      if (originalRoom) {
        assert.equal(await swapRoom(d.user, counter.offer), originalRoom);
        assert.equal(await swapRoom(buyer, counter.offer), originalRoom);
        await assert.rejects(swapRoom(outsider, counter.offer), /unavailable/i);
      }
      await assert.rejects(
        command(d.user, { kind: "accept-swap", offer: seed.offer, fee: 50 }),
        /no longer open/,
      );
      await command(d.user, { kind: "cancel-swap", offer: counter.offer });
      const [expired] =
        await native`insert into commercial_billing.card_swaps(maker,taker,offered,requested,expires) values(${buyer},${d.user},${opened.cards[0].id},${opened.cards[8].id},now()-interval '1 second') returning id`;
      await assert.rejects(
        command(d.user, { kind: "accept-swap", offer: expired.id, fee: 50 }),
        /no longer open/,
      );
      assert.equal((await ledger.wallet(buyer)).balance, before);
      const secondOffer = await command(buyer, proposal);
      const accept = { kind: "accept-swap", offer: secondOffer.offer, fee: 50 },
        same = randomUUID();
      const both = await Promise.all([
        command(d.user, accept, same),
        command(d.user, accept, same),
      ]);
      assert.deepEqual(both[0], both[1]);
      assert.equal((await ledger.wallet(buyer)).balance, before - 50);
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
        await native`select count(*)::int n from commercial_billing.lines where journal=${"swap:" + secondOffer.offer} and account='system:swap-fees' and amount=50`;
      assert.equal(fees.n, 1);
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
        fee: 50,
      });
      const beforeCancel = (await ledger.wallet(buyer)).balance;
      const resolutions = await Promise.allSettled([
        command(d.user, {
          kind: "accept-swap",
          offer: cancelRace.offer,
          fee: 50,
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
        beforeCancel - (accepted ? 50 : 0),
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
        fee: 50,
      });
      // A custody lock acquired after the proposal prevents completion.
      await native`update commercial_billing.cards set locked=true where id=${contested}`;
      await assert.rejects(
        command(d.user, { kind: "accept-swap", offer: bid.offer, fee: 50 }),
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
        command(d.user, { kind: "accept-swap", offer: bid.offer, fee: 50 }),
      ]);
      assert.equal(attempts.filter((r) => r.status === "fulfilled").length, 1);
      const purchased = attempts[0].status === "fulfilled";
      assert.equal(
        (await ledger.wallet(outsider)).balance,
        startingBuyer - (purchased ? 200 : 0),
      );
      assert.equal(
        (await ledger.wallet(buyer)).balance,
        startingMaker - (purchased ? 0 : 50),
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
        async (promoTest) => {
          // This fixture also funds a wallet and issues an Owner award.
          await native`update commercial_billing.control set approvals=approvals || '{"validUntil":"2099-01-01T00:00:00Z"}'::jsonb`;
          const owner = randomUUID(),
            session = randomUUID();
          await native`insert into auth.users(id,email_confirmed_at) values(${owner},now())`;
          await native`insert into auth.sessions(id,user_id) values(${session},${owner})`;
          await native`insert into public.profiles(id,country,state,age_attested,accepted_version) values(${owner},'AU','NSW',true,${version})`;
          await native`insert into private.roles(user_id,role) values(${owner},'owner')`;
          await fundMember(d.user, "-new");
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
              // A generic plan used to check the daily-reward table grant even on a promotional draw.
              await tx`set local plan_cache_mode = force_generic_plan`;
              const [acl] = await tx`select has_table_privilege(current_user,'commercial_billing.core_rewards','select') permitted`;
              assert.equal(acl.permitted, false);
              await tx`select set_config('request.jwt.claim.sub',${owner},true),set_config('request.jwt.claims',${JSON.stringify({ sub: owner, session_id: session, aal: "aal2" })},true)`;
            },
            { terms: version, privacy: version },
          );
          const freeAward = await awardFor(unfunded[0]);
          const freePack = await ledger.openPack(unfunded[0], freeAward.packs[0].id, async () => {});
          assert.equal((await view(unfunded[0]).read({sport: "nfl"})).purchaseRequired, true);
          await assert.rejects(command(unfunded[0], { ...list, card: freePack.cards[0].id }), /verified in-app credit purchase/i);
          await assert.rejects(command(unfunded[0], { kind: "offer-swap", offered: freePack.cards[0].id, requested: opened.cards[0].id, fee: 0 }));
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
            fee: 50,
          });
          await command(d.user, {
            kind: "accept-swap",
            offer: swap.offer,
            fee: 50,
          });
          assert.equal((await ledger.wallet(buyer)).balance, buyerStart - 150);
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

          await promoTest.test("seasonal free exchanges, owner controls and uncapped commercial settlement", async () => {
            const [a, b] = unfunded;
            const dates = await native`select
              ((now() at time zone 'Australia/Sydney')::date)::text today,
              ((now() at time zone 'Australia/Sydney')::date+1)::text tomorrow`;
            const {today, tomorrow} = dates[0];
            const schedule = (revision: number, enabled: boolean, start = today, who = owner, aal = "aal2") =>
              sql!.begin(async raw => {
                const tx = raw as unknown as Sql;
                await tx`set local role docked_app`;
                await tx`select set_config('request.jwt.claim.sub',${who},true),
                  set_config('request.jwt.claims',${JSON.stringify({sub: who, session_id: who === owner ? session : sessions[who], aal})},true)`;
                const [r] = await tx`select private.owner_market_period('swaps',${revision},${enabled},${start}::date,${tomorrow}::date) p`;
                return r.p;
              });
            await assert.rejects(schedule(0, true, today, a), /Owner MFA/);
            await assert.rejects(schedule(0, true, today, owner, "aal1"), /Owner MFA/);
            assert.equal((await schedule(0, true, tomorrow)).is_open, false);
            assert.equal((await schedule(1, true)).is_open, true);
            await native`update commercial_billing.control set rolling_core_enabled=true where id`;
            const claimCore = async (member: string, previous: string | null = null) => {
              const pack = await sql!.begin(async raw => {
                const tx = raw as unknown as Sql;
                await access(member).actor(tx);
                await tx`select set_config('docked.reward_terms',${version},true),set_config('docked.reward_privacy',${version},true)`;
                return (await tx`select commercial_billing.claim_rolling_core(${member},'nfl',${previous}) id`)[0].id;
              });
              return (await ledger.openPack(member,pack,async()=>{})).cards;
            };
            const [aCore, bCore] = await Promise.all([claimCore(a),claimCore(b)]);
            const postCore = {kind:"list-core-swap",card:aCore[0].id};
            await assert.rejects(command(a,{...list,card:aCore[0].id}),/only.*swap/i);
            await assert.rejects(command(b,postCore),/owned/i);
            await assert.rejects(command(a,{kind:"list-core-swap",card:freePack.cards[0].id}),/Core/i);
            const limitedCard = freePack.cards[0].id;
            const swapListing = await command(a,{kind:"list-for-swaps",card:limitedCard});
            const publicSwap = (await view(b).read({sport:"nfl",listing:swapListing.listing})).rows[0];
            assert.equal(publicSwap.card.id,limitedCard);
            assert.equal(publicSwap.price,0);
            assert.equal(publicSwap.preference,"swap");
            await assert.rejects(command(b,{kind:"review-buy",listing:swapListing.listing}),/swaps only/i);
            await assert.rejects(command(a,{kind:"reprice-listing",listing:swapListing.listing,price:250,expectedRevision:1}),/remove/i);
            const offerForLimited = await command(b,{kind:"offer-swap",offered:bCore[1].id,requested:limitedCard,fee:0});
            assert.equal((await view(b).read({sport:"nfl",sell:bCore[1].id})).outgoingSwap,true);
            assert.equal((await view(a).read({sport:"nfl",sell:bCore[1].id})).outgoingSwap,false);
            await command(b,{kind:"cancel-swap",offer:offerForLimited.offer});
            await command(a,{kind:"cancel-listing",listing:swapListing.listing,expectedRevision:1});
            const coreListing = await command(a,postCore);
            const browseCore = await view(b).read({sport:"nfl", listing:coreListing.listing});
            assert.equal(browseCore.rows[0].preference,"swap");
            assert.equal(browseCore.rows[0].seller, "@qa" + a.replaceAll("-", "").slice(0, 16));
            await assert.rejects(command(b,{kind:"review-buy",listing:coreListing.listing}),/swaps only/i);
            await assert.rejects(command(a,{kind:"reprice-listing",listing:coreListing.listing,price:250,expectedRevision:1}),/remove/i);
            await assert.rejects(native`update commercial_billing.listings set price=250,revision=2 where id=${coreListing.listing}`,/swap only/i);
            const coreOffer = await command(b,{kind:"offer-swap",offered:bCore[0].id,requested:aCore[0].id,fee:0});
            const confirmCore = {kind:"accept-swap",offer:coreOffer.offer,fee:0};
            const confirmKey = randomUUID();
            await command(a,confirmCore,confirmKey);
            await command(a,confirmCore,confirmKey);
            assert.equal((await native`select count(*)::int n from commercial_billing.ownership_events where reference=${"swap:"+coreOffer.offer}`)[0].n,2);
            assert.equal((await native`select count(*)::int n from commercial_billing.journals where id=${"swap:"+coreOffer.offer}`)[0].n,0);
            const owners = await native`select id,owner_id,serial from commercial_billing.cards where id in (${aCore[0].id},${bCore[0].id})`;
            for(const [card,recipient] of [[aCore[0],b],[bCore[0],a]] as const) {
              const saved=owners.find(c=>c.id===card.id);
              assert.equal(saved?.owner_id,recipient);
              assert.equal(Number(saved?.serial),card.serial);
            }
            const waitingCore = await command(a,{kind:"list-core-swap",card:aCore[1].id});
            const coreChat = await sql!.begin(async raw => {
              const tx = raw as unknown as Sql;
              await access(b).actor(tx);
              return writeConversation(tx, b, "acceptance", {kind:"message", request:randomUUID(), listing:waitingCore.listing, body:"Would you swap for another Core midfielder?"}, access(b).party);
            });
            await assert.rejects(sql!.begin(async raw => {
              const tx = raw as unknown as Sql;
              await access(a).actor(tx);
              return writeConversation(tx, a, "acceptance", {kind:"price", request:randomUUID(), room:coreChat.room!, price:10, revision:1}, access(a).party);
            }), /sale listing/i);
            const waitingOffer = await command(b,{kind:"offer-swap",offered:bCore[1].id,requested:aCore[1].id,fee:0});
            await assert.rejects(schedule(1, false), /reload/);
            assert.equal((await view(a).read({sport: "nfl"})).purchaseRequired, false);
            const bAward = await awardFor(b);
            const bPack = await ledger.openPack(b, bAward.packs[0].id, async () => {});
            const aCard = freePack.cards[0].id, bCard = bPack.cards[0].id;
            const aList = { ...list, card: aCard, price: 80000 };
            await assert.rejects(command(a, aList), /Review the current/);
            const listing = await command(a, {...aList, policy: saleFeePolicy});
            assert.equal(listing.fee, 4000);
            const proposed = {kind:"offer-swap", offered:bCard, requested:aCard, fee:0};
            await assert.rejects(command(b, {...proposed, fee:50}), /fee changed/i);
            const beforeClose = await command(b, proposed);
            assert.equal((await schedule(2, false)).is_open, false);
            assert.equal((await view(b).read({sport:"nfl",listing:waitingCore.listing})).total,0);
            await assert.rejects(command(b,{kind:"list-core-swap",card:bCore[2].id}));
            await assert.rejects(command(a,{kind:"accept-swap",offer:waitingOffer.offer,fee:0}));
            await command(a,{kind:"cancel-listing",listing:waitingCore.listing});
            assert.equal((await view(a).read({sport:"nfl"})).purchaseRequired, true);
            assert.equal((await view(d.other).read({sport:"nfl"})).offersEnabled, false);
            await assert.rejects(command(a,{kind:"accept-swap",offer:beforeClose.offer,fee:0}), /period/i);
            await schedule(3, true);
            await assert.rejects(command(a,{kind:"accept-swap",offer:beforeClose.offer,fee:0}), /no longer open/);
            const offer = await command(b, proposed);
            const req = randomUUID();
            const accept = {kind:"accept-swap",offer:offer.offer,fee:0};
            assert.equal((await command(a,accept,req)).fee, 0);
            assert.equal((await command(a,accept,req)).fee, 0);
            assert.equal((await native`select count(*)::int n from commercial_billing.journals where id=${"swap:"+offer.offer}`)[0].n, 0);
            assert.equal((await native`select count(*)::int n from commercial_billing.ownership_events where reference=${"swap:"+offer.offer}`)[0].n, 2);
            const buyer = outsider;
            for (let i=0; i<18; i++) await fundMember(buyer, "-season-"+i);
            const large = await command(b,{...aList,policy:saleFeePolicy});
            const review = await command(buyer,{kind:"review-buy",listing:large.listing});
            const sold = await command(buyer,{...buy(review),listing:large.listing,expectedPrice:80000,policy:saleFeePolicy});
            assert.equal(sold.receipt.net, 76000);
            assert.equal(sold.receipt.fee, 4000);
            assert.equal((await native`select amount::int amount from commercial_billing.lines where journal=${"sale:"+large.listing} and account='system:sale-fees'`)[0].amount,4000);
            // Seed four prior days on the disposable database using the normal
            // member claim. Each immutable receipt starts with its fixture date.
            await native.unsafe(`create function public.fixture_swap_claim_day() returns trigger language plpgsql as $$
              begin new.created_at := clock_timestamp() - (4 - (select count(*) from commercial_billing.core_rewards where member_id=new.member_id)) * interval '25 hours'; return new; end $$;
              create trigger fixture_swap_claim_day before insert on commercial_billing.core_rewards for each row execute function public.fixture_swap_claim_day()`).simple();
            let priorPack: string | null = null;
            try {
              for (let i = 0; i < 4; i++) {
                await claimCore(outsider, priorPack);
                priorPack = (await native`select id from commercial_billing.core_rewards where member_id=${outsider} order by created_at desc limit 1`)[0].id;
              }
            } finally {
              await native.unsafe("drop trigger fixture_swap_claim_day on commercial_billing.core_rewards; drop function public.fixture_swap_claim_day()").simple();
            }
            const visualCards = await claimCore(outsider, priorPack);
            const firstPage = await view(outsider).read({ sport: "nfl", swapPage: 0 });
            const secondPage = await view(outsider).read({ sport: "nfl", swapPage: 1 });
            assert.equal(firstPage.swapCards?.length, 12);
            assert.equal(firstPage.moreSwapCards, true);
            assert.ok(secondPage.swapCards?.length);
            assert.equal(secondPage.moreSwapCards, false);
            const eligible = [...firstPage.swapCards!, ...secondPage.swapCards!];
            assert.equal(new Set(eligible.map(c => c.id)).size, eligible.length);
            assert(!eligible.some(c => c.id === aCore[2].id));
            const pick = (filters: object) => view(outsider).read(
              { sport: "nfl", swapPage: 0, ...filters }, "swap-cards",
            );
            const later = secondPage.swapCards![0];
            const exact = await pick({
              swapSport: later.sport, swapSearch: "#00" + later.serial,
              swapRarity: later.rarity, swapPosition: later.position,
            });
            assert.ok(exact.swapCards.some(c => c.id === later.id));
            assert.ok(exact.swapCards.every(c => c.serial === later.serial &&
              c.rarity === later.rarity && c.position === later.position && c.sport === later.sport));
            assert.ok(exact.swapPositions.includes(later.position));
            assert.equal("wallet" in exact, false);
            for (const term of [later.team, later.name]) {
              const match = await pick({ swapSearch: term.toUpperCase() });
              const expected = eligible.filter(c => [c.name, c.team].some(v => v.toLowerCase().includes(term.toLowerCase())));
              assert.deepEqual(match.swapCards, expected.slice(0, 12));
              assert.equal(match.moreSwapCards, expected.length > 12);
            }
            assert.deepEqual((await pick({swapSearch: "%_"})).swapCards, []);
            assert.deepEqual((await pick({swapPage: 1})).swapCards, secondPage.swapCards);
            await assert.rejects(pick({swapRarity: "OTHER"}));
            if (process.env.DOCKED_CORE_SWAP_BROWSER === "true")
              await commercialMarketBrowser(ledger,a,outsider,access,version,visualCards[2].id,aCore[2].id,true,false,bCard);
            await schedule(4, false);
            assert.deepEqual((await pick({})).swapCards, []);
            assert.equal((await view(buyer).read({sport:"nfl"})).tradingEnabled,true);
            assert.equal((await view(buyer).read({sport:"nfl"})).offersEnabled,false);
          });
          await promoTest.test(
            "private discussion, named buyer confirmation and competing public purchase",
            async () => {
              const seller = d.user,
                [buyer, other] = unfunded;
              const { listing } = await command(seller, {
                ...listingCommand,
                card: original[2].id,
                price: 1000,
                policy: saleFeePolicy,
              });
              for (const member of [buyer, other])
                await fundMember(member, "-private");
              const run = <T>(u: string, fn: (tx: Sql) => Promise<T>) =>
                sql!.begin(async (raw) => {
                  const tx = raw as unknown as Sql;
                  await access(u).actor(tx);
                  return fn(tx);
                });
              const send = (u: string, input: unknown) =>
                run(u, (tx) =>
                  writeConversation(
                    tx,
                    u,
                    "acceptance",
                    conversationInput.parse(input),
                    access(u).party,
                  ),
                );
              const read = (u: string, room: string) =>
                run(u, (tx) =>
                  readConversations(
                    tx,
                    u,
                    { terms: version, privacy: version },
                    room,
                  ),
                );
              const msg = {
                kind: "message",
                listing,
                request: randomUUID(),
                body: "Would you swap for my midfielder, or take 800 credits?",
              };
              const room = (await send(buyer, msg)).room!;
              // Keep the long history isolated from the subsequent alert-count and rate-limit assertions.
              const historyChecked = Error("fixture rollback");
              await assert.rejects(native.begin(async raw => {
                const tx = raw as unknown as Sql;
                const [original] = await tx`select id from commercial_billing.market_messages where room=${room} limit 1`;
                await tx`insert into commercial_billing.market_messages(room,author,request_id,kind,body,created_at)
                  select ${room},${buyer},gen_random_uuid(),'message','Synthetic chat history',now()+n*interval '1 second' from generate_series(1,45) n`;
                await access(seller).actor(tx);
                const latest = await readConversations(tx,seller,{terms:version,privacy:version},room);
                assert.equal(latest.messages.length,40);
                assert(!latest.messages.some(m=>m.id===original.id));
                const focused = await readConversations(tx,seller,{terms:version,privacy:version},room,undefined,original.id);
                assert(focused.focusedHistory);
                assert.equal(focused.messages.at(-1)?.id,original.id);
                throw historyChecked;
              }), error => error === historyChecked);
              const chatNotices = (u: string) => native`select n.title,n.href from private.social_notifications n
                join private.social_profiles p on p.id=n.recipient_id where p.user_id=${u} and n.href=${"/notifications?trade="+room}
                and n.group_key='Trade messages'`;
              assert.equal((await chatNotices(seller)).length,1);
              assert.equal((await chatNotices(buyer)).length,0);
              const endpoint = (u: string) => "native:fcm:isolated-" + u;
              const device = async (u: string, action: string) => native.begin(async (raw) => {
                await raw`select set_config('request.jwt.claim.sub',${u},true),set_config('request.jwt.claims',${JSON.stringify({sub:u,session_id:sessions[u]})},true)`;
                await raw`set local role docked_app`;
                return (await raw`select private.market_offer_device(${endpoint(u)},'{}',${action}) ok`)[0].ok;
              });
              assert.equal(await device(seller,"status"),false);
              for (const u of [seller,buyer,other]) assert.equal(await device(u,"enable"),true);
              assert.equal((await send(buyer, msg)).room, room);
              assert.equal((await read(seller, room)).messages.length, 1);
              assert.equal((await native`select * from private.claim_market_offer_push()`).length,0);
              const suggestion = { ...msg, room, suggestedPrice: 800, request: randomUUID(), body: "Would you accept 800 Docked Credits for this card?" };
              await assert.rejects(send(seller,suggestion));
              await send(buyer,suggestion);
              await send(buyer,suggestion);
              const [alert,...duplicates] = await native`select * from private.claim_market_offer_push()`;
              assert.equal(duplicates.length,0);
              assert.equal(alert.endpoint,endpoint(seller));
              assert.equal(alert.room,room);
              assert.equal((await native`select * from private.claim_market_offer_push()`).length,0);
              await native`select private.finish_market_offer_push(${alert.id},${alert.lease},'sent')`;
              assert.equal(await device(seller,"disable"),false);
              await send(buyer,{...suggestion,request:randomUUID()});
              assert.equal((await native`select * from private.claim_market_offer_push()`).length,0);
              assert.equal((await native`select count(*)::int n from private.market_offer_deliveries`)[0].n,1);
              assert.equal((await chatNotices(seller)).length,1);
              assert.equal(await device(seller,"chat-status"),false);
              for (const u of [buyer,seller,other]) assert.equal(await device(u,"chat-enable"),true);
              assert.equal(await device(seller,"status"),false);
              const sellerReply = { ...msg, room, request:randomUUID(), body:"Yes, still available." };
              await send(seller,sellerReply);
              await send(seller,sellerReply);
              assert.equal((await native`select * from private.claim_market_offer_push()`).length,0);
              const [replyJob,...extra] = await native`select * from private.claim_market_alerts(true)`;
              assert.equal(extra.length,0);
              assert.equal(replyJob.chat,true);
              assert.equal(replyJob.endpoint,endpoint(buyer));
              assert.equal(replyJob.room,room);
              assert.equal((await chatNotices(buyer)).length,1);
              await native`select private.finish_market_offer_push(${replyJob.id},${replyJob.lease},'sent')`;
              await send(buyer,{...msg,room,request:randomUUID()});
              const [sellerJob,...unexpected] = await native`select * from private.claim_market_alerts(true)`;
              assert.equal(unexpected.length,0);
              assert.equal(sellerJob.endpoint,endpoint(seller));
              await native`select private.finish_market_offer_push(${sellerJob.id},${sellerJob.lease},'sent')`;
              await send(buyer,{...msg,room,request:randomUUID()});
              assert.equal(await device(seller,"chat-disable"),false);
              assert.equal(await device(seller,"chat-enable"),true);
              assert.equal((await native`select * from private.claim_market_alerts(true)`).length,0);
              assert.equal((await chatNotices(other)).length,0);
              const noticesBeforeMute = (await chatNotices(seller)).length;
              await native`insert into private.social_mutes(actor_id,target_id) values(${profiles[seller]},${profiles[buyer]})`;
              await send(buyer,{...msg,room,request:randomUUID()});
              assert.equal((await chatNotices(seller)).length,noticesBeforeMute);
              assert.equal((await native`select * from private.claim_market_alerts(true)`).length,0);
              await native`delete from private.social_mutes where actor_id=${profiles[seller]} and target_id=${profiles[buyer]}`;
              await assert.rejects(read(other, room));
              assert.equal(
                (
                  await run(
                    other,
                    (tx) =>
                      tx`select id from commercial_billing.market_messages where room=${room}`,
                  )
                ).length,
                0,
              );
              await assert.rejects(
                send(other, { ...msg, room, request: randomUUID() }),
              );
              const propose = {
                kind: "price",
                room,
                request: randomUUID(),
                price: 800,
                revision: 1,
              };
              await assert.rejects(send(buyer, propose));
              await send(seller, propose);
              const [counter,...otherJobs] = await native`select * from private.claim_market_offer_push()`;
              assert.equal(counter.endpoint,endpoint(buyer));
              assert.equal(counter.room,room);
              assert.equal(otherJobs.length,0);
              await native`select private.finish_market_offer_push(${counter.id},${counter.lease},'sent')`;
              const offer = (await read(buyer, room)).messages.find(
                (m) => m.active,
              )!.id;
              const market = (u: string, c: object, key = randomUUID()) =>
                ledger.command(
                  u,
                  { request: key, command: c },
                  { ...access(u), privateOffers: true },
                );
              const preview = {
                kind: "review-buy",
                listing,
                privateOffer: offer,
              };
              await assert.rejects(command(buyer, preview), /unavailable/i);
              await assert.rejects(market(other, preview), /unavailable/i);
              const first = await market(buyer, preview);
              assert.equal(first.price, 800);
              assert.equal(first.fee, 40);
              assert.equal(first.net, 760);
              assert.equal(
                Number(
                  (
                    await native`select price from commercial_billing.listings where id=${listing}`
                  )[0].price,
                ),
                1000,
              );
              assert.equal(
                (
                  await native`select owner_id from commercial_billing.cards where id=${original[2].id}`
                )[0].owner_id,
                seller,
              );
              const purchase = (r: Record<string, any>) => ({
                kind: "buy",
                listing,
                review: r.review,
                expectedPrice: r.price,
                policy: r.policy,
                confirmed: true,
                ...(r.privateOffer ? { privateOffer: r.privateOffer } : {}),
              });
              await send(seller, {
                kind: "withdraw",
                room,
                request: randomUUID(),
              });
              await assert.rejects(
                market(buyer, purchase(first)),
                /expired|changed/i,
              );
              await send(seller, { ...propose, request: randomUUID() });
              const second = (await read(buyer, room)).messages.find(
                (m) => m.active,
              )!.id;
              const valid = await market(buyer, {
                ...preview,
                privateOffer: second,
              });
              const publicReview = await market(other, {
                kind: "review-buy",
                listing,
              });
              assert.equal(publicReview.price, 1000);
              const key = randomUUID();
              const paid = await market(buyer, purchase(valid), key);
              assert.deepEqual(await market(buyer, purchase(valid), key), paid);
              assert.equal(paid.receipt.price, 800);
              assert.equal(paid.receipt.askingPrice, 1000);
              await assert.rejects(
                market(other, purchase(publicReview)),
                /available/i,
              );
              assert.equal(
                (
                  await native`select count(*)::int n from commercial_billing.ownership_events where reference=${"sale:" + listing}`
                )[0].n,
                1,
              );
              assert.equal(
                (
                  await native`select sum(amount)::int total from commercial_billing.lines where journal=${"sale:" + listing}`
                )[0].total,
                0,
              );
              if (process.env.DOCKED_PRIVATE_MARKET_BROWSER === "true") {
                const next = await command(buyer, {
                  ...listingCommand,
                  card: original[2].id,
                  price: 1000,
                  policy: saleFeePolicy,
                });
                await commercialMarketBrowser(
                  ledger,
                  buyer,
                  other,
                  access,
                  version,
                  next.listing,
                  original[2].id,
                  false,
                  true,
                );
              }
              const message = (await read(seller, room)).messages[0].id;
              const raceSeller =
                process.env.DOCKED_PRIVATE_MARKET_BROWSER === "true"
                  ? other
                  : buyer;
              const publicBuyer = raceSeller === other ? buyer : other;
              await fundMember(seller, "-private-race");
              const raceListing = (
                await command(raceSeller, {
                  ...listingCommand,
                  card: original[2].id,
                  price: 180,
                  policy: saleFeePolicy,
                })
              ).listing;
              const secondRoom = (
                await send(seller, {
                  ...msg,
                  listing: raceListing,
                  request: randomUUID(),
                })
              ).room!;
              await send(raceSeller, {
                ...propose,
                room: secondRoom,
                price: 140,
                request: randomUUID(),
              });
              const privateId = (await read(seller, secondRoom)).messages.find(
                (m) => m.active,
              )!.id;
              const [privateReview, fullPriceReview] = await Promise.all([
                market(seller, {
                  kind: "review-buy",
                  listing: raceListing,
                  privateOffer: privateId,
                }),
                market(publicBuyer, {
                  kind: "review-buy",
                  listing: raceListing,
                }),
              ]);
              const competing = await Promise.allSettled([
                market(seller, {
                  ...purchase(privateReview),
                  listing: raceListing,
                }),
                market(publicBuyer, {
                  ...purchase(fullPriceReview),
                  listing: raceListing,
                }),
              ]);
              assert.equal(
                competing.filter((r) => r.status === "fulfilled").length,
                1,
              );
              assert.equal(
                (
                  await native`select count(*)::int n from commercial_billing.ownership_events where reference=${"sale:" + raceListing}`
                )[0].n,
                1,
              );
              await send(seller, { kind: "report", message, reason: "other" });
              await send(seller, { kind: "block", message, reason: "other" });
              await assert.rejects(read(buyer, room));
            },
          );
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
