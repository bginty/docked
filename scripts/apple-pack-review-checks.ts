import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import {
  commercialAppleProducts,
  commercialPack,
} from "../src/core/commercial-billing";
import type { CommercialLedger } from "../src/server/commercial-ledger";
import {
  applePreviewReceipt,
  appleCommercialReceipt,
} from "../src/server/apple-commercial-verifier";
import {
  assertApplePreviewInventory,
  fullPreviewAppleWallet,
} from "../src/server/apple-preview-pack";
import config from "../config/mobile-store-release.json";
import { Environment } from "@apple/app-store-server-library";
import { CommercialMemberView } from "../src/server/commercial-member-view";

/** Post-verification financial fixture only. This is called in the disposable pack/roster cluster. */
export async function checkApplePackJourney(
  db: Sql,
  ledger: CommercialLedger,
  member: string,
  other: string,
) {
  const url = new URL(process.env.COMMERCIAL_ACCEPTANCE_DB ?? "");
  assert.equal(url.hostname, "127.0.0.1");
  assert.equal(url.pathname, "/commercial_acceptance");
  assert.equal(ledger.environment, "acceptance");
  const [scope] = await db`select count(*)::int as n,
    bool_and(snapshot->>'synthetic'='true' and rights_reference='FICTIONAL LOOPBACK FIXTURE ONLY') as fictional
    from commercial_billing.definitions where approved`;
  assert(scope.n > 0 && scope.fictional === true);
  const product = commercialAppleProducts.find((item) => item.credits === 700)!;
  const id = "200010004000123";
  const account = randomUUID(),
    now = Date.now();
  const decoded = {
    environment: Environment.SANDBOX,
    bundleId: config.appleBundleId,
    transactionId: id,
    appAccountToken: account,
    storefront: "AUS",
    currency: "AUD",
    type: "Consumable",
    quantity: 1,
    inAppOwnershipType: "PURCHASED",
    productId: product.id,
    signedDate: now,
    purchaseDate: now - 1000,
    price: product.audCents * 10,
  };
  assert.equal(applePreviewReceipt(decoded, account).environment, "acceptance");
  assert.throws(() => appleCommercialReceipt(decoded, account));
  assert.throws(() =>
    applePreviewReceipt(
      { ...decoded, environment: Environment.PRODUCTION },
      account,
    ),
  );
  assert.throws(() =>
    applePreviewReceipt({ ...decoded, currency: "USD" }, account),
  );
  assert.equal(
    applePreviewReceipt({ ...decoded, price: 99000 }, account).state,
    "REVIEW",
  );
  await assert.rejects(
    assertApplePreviewInventory(db),
    /fictional pack inventory/,
  );
  // Simulate the established Preview fixture's proprietary provenance on a separate fictional sport.
  await db`update commercial_billing.definitions set approved=false`;
  await db`insert into commercial_billing.definitions(player_id,sport,rarity,lifetime_cap,approved,rights_reference,snapshot)
    select player_id,'afl',rarity,lifetime_cap,true,'isolated-v30-synthetic-fixture',
      snapshot || '{"testInventory":true,"position":"MID"}'::jsonb from commercial_billing.definitions where sport='nfl'`;
  const authorize = assertApplePreviewInventory;
  let allowed = true,
    readbacks = 0;
  const service = fullPreviewAppleWallet(
    {
      member,
      account,
      ledger,
      reader: {
        getTransactionInfo: async (reference) => {
          assert.equal(reference, id);
          readbacks++;
          return { signedTransactionInfo: "fixture-readback" };
        },
      },
      withGrant: async <T>(operation: () => Promise<T>) => {
        if (!allowed) throw Error("Removed fixture grant");
        return operation();
      },
      rate: async () => true,
    },
    {
      verifyAndDecodeTransaction: async (encoded) => {
        if (!["fixture-original", "fixture-readback"].includes(encoded))
          throw Error("Fixture signature rejected");
        return decoded;
      },
    },
  );
  assert.equal((await service.session()).sandboxBalance, 0);
  await assert.rejects(
    service.receipt({ token: "made-up" }),
    /signature rejected/,
  );
  assert.equal(readbacks, 0);
  allowed = false;
  await assert.rejects(
    service.receipt({ token: "fixture-original" }),
    /Removed fixture grant/,
  );
  allowed = true;
  assert.equal(
    (await service.receipt({ token: "fixture-original" })).receipt,
    id,
  );
  assert.equal(
    (await service.receipt({ token: "fixture-original" })).state,
    "PURCHASED",
  );
  assert.equal(readbacks, 2);
  assert.equal((await service.session()).sandboxBalance, 700);
  assert.equal((await ledger.wallet(member)).spendable, 700);
  const viewAuth = () => assertApplePreviewInventory(ledger.sql);
  const shop = new CommercialMemberView(ledger, member, viewAuth);
  const offers = await shop.packs();
  const canonical = commercialPack("afl", "STANDARD", 9);
  const quote = offers.products.find((item) => item.id === canonical.id)!;
  assert(quote.available);
  assert.equal(quote.price, 700);
  assert.equal(quote.version, canonical.configurationHash);
  const request = randomUUID();
  const input = {
    sport: "afl",
    family: "STANDARD",
    size: 9,
    configurationHash: quote.version!,
    confirmed: true,
  } as const;
  const [first, retry] = await Promise.all([
    ledger.buyPack(member, request, input, authorize),
    ledger.buyPack(member, request, input, authorize),
  ]);
  assert.equal(first.id, retry.id);
  assert.equal((await ledger.wallet(member)).spendable, 0);
  assert.equal((await service.session()).sandboxBalance, 0);
  const saved = await shop.packs();
  assert(saved.packs.some((p) => p.id === first.id && p.status === "SEALED"));
  assert.equal((await shop.collection({ sport: "afl" })).total, 0);
  await assert.rejects(
    ledger.openPack(other, first.id, authorize),
    /not found/,
  );
  const revealed = await ledger.openPack(member, first.id, authorize);
  assert.equal(revealed.cards.length, 9);
  const recovered = await ledger.openPack(member, first.id, authorize);
  assert.deepEqual(recovered, revealed);
  const collection = await new CommercialMemberView(
    ledger,
    member,
    viewAuth,
  ).collection({ sport: "afl" });
  assert.equal(collection.total, 9);
  assert.deepEqual(
    collection.cards.map((c) => c.id).sort(),
    revealed.cards.map((c) => c.id).sort(),
  );
  assert.equal(
    (
      await new CommercialMemberView(ledger, other, viewAuth).collection({
        sport: "afl",
      })
    ).total,
    0,
  );
  const [supply] =
    await db`select count(*)::int issued, count(distinct (definition, serial))::int unique_serials,
    (select coalesce(sum(issued-legacy_issued),0)::int from commercial_billing.definitions) as used from commercial_billing.cards`;
  assert.deepEqual(
    [supply.issued, supply.unique_serials, supply.used],
    [9, 9, 9],
  );
  console.log(
    "PASS synthetic Apple record -> 700 isolated credits -> normal Standard 9 purchase, duplicate retry, saved pack, genuine reveal, receipt reload, My Cards and unique serial accounting; separate member cannot open or see it.",
  );
}
