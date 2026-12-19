import test from "node:test";
import assert from "node:assert/strict";
import { hasRequiredPackSupply } from "../../src/core/commercial-pack-supply";
import {
  commercialPack,
  commercialSports,
} from "../../src/core/commercial-billing";
import {
  commercialPackOffers,
  paidPackOffers,
  paidPackWeights,
} from "../../src/core/paid-pack-catalogue";
import { digest } from "../../src/core/scoring-engine";
import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import { CommercialLedger } from "../../src/server/commercial-ledger";

test("a free referral with a matching Standard quote cannot be replayed as a paid receipt", async () => {
  const member = randomUUID();
  const spin = randomUUID();
  const product = commercialPack("afl", "STANDARD", 3);
  const stored = {
    id: randomUUID(),
    product,
    price: 0,
    award_id: null,
    referral_spin_id: spin,
  };
  let authorized = false;
  const lookup = (query: TemplateStringsArray, ...values: unknown[]) => {
    assert(authorized);
    assert.equal(
      query.join("?"),
      "select p.id,p.price,p.product,to_jsonb(p)->>'award_id' award_id from commercial_billing.packs p where p.member_id=? and p.request=?",
    );
    assert.deepEqual(values, [member, spin]);
    return [stored];
  };
  const db = {
    begin: (work: (tx: typeof lookup) => unknown) => work(lookup),
  } as unknown as Sql;
  class ReceiptFixture extends CommercialLedger {
    protected override async control() {
      return { environment: "acceptance", issuance_enabled: true };
    }
    protected override async accounts() {
      // This fixture exercises a receipt already locked to its member.
    }
  }
  const ledger = new ReceiptFixture(db, "acceptance", {
    active: "fixture",
    values: { fixture: Buffer.alloc(32) },
  });
  await assert.rejects(
    ledger.buyPack(
      member,
      spin,
      {
        sport: "afl",
        family: "STANDARD",
        size: 3,
        configurationHash: product.configurationHash,
        confirmed: true,
      },
      async () => { authorized = true; },
    ),
    /conflicts with original product/,
  );
});

test("only Premium nine changes price and version across the eighteen commercial offers", () => {
  for (const sport of commercialSports) {
    for (const old of paidPackOffers) {
      const product = commercialPack(sport, old.type, old.cards);
      const previous = {
        ...old,
        id: `${sport}:${old.id}`,
        sport,
        version: old.id,
        weights: paidPackWeights[old.type],
        guaranteedSlots: {},
        exhaustion: "FAIL_ENTIRE_PACK",
        duplicatePlayers: "deny",
      };
      if (old.type === "PREMIUM" && old.cards === 9) {
        assert.equal(old.priceCredits, 5000);
        assert.equal(product.priceCredits, 4900);
        assert.notEqual(product.configurationHash, digest(previous));
        assert.notEqual(product.version, previous.version);
        assert.deepEqual(product.weights, previous.weights);
      } else {
        assert.equal(product.configurationHash, digest(previous));
      }
    }
  }
});

test("all sport/size variants require distinct supply for every positive-weight rarity", () => {
  for (const sport of commercialSports)
    for (const offer of commercialPackOffers) {
      const p = commercialPack(sport, offer.type, offer.cards);
      const supply = Object.entries(p.weights).map(([rarity, weight]) => ({
        rarity,
        players: weight ? offer.cards : 0,
      }));
      const unchanged = structuredClone(p);
      assert.equal(hasRequiredPackSupply(p, supply), true);
      for (const exhausted of supply.filter(
        (s) => p.weights[s.rarity as keyof typeof p.weights] > 0,
      )) {
        assert.equal(
          hasRequiredPackSupply(
            p,
            supply.map((s) =>
              s.rarity === exhausted.rarity
                ? { ...s, players: offer.cards - 1 }
                : s,
            ),
          ),
          false,
        );
      }
      assert.deepEqual(p, unchanged);
    }
});

test("missing, fractional or invalid supply cannot satisfy a required rarity", () => {
  const p = commercialPack("afl", "PREMIUM", 1);
  const supply = [
    { rarity: "ULTRA_RARE", players: 1 },
    { rarity: "LEGENDARY", players: 1 },
  ];
  assert.equal(hasRequiredPackSupply(p, supply), false);
  for (const players of [-1, 0.5, NaN, Infinity])
    assert.equal(
      hasRequiredPackSupply(p, [...supply, { rarity: "ICON", players }]),
      false,
    );
  assert.equal(
    hasRequiredPackSupply(p, [...supply, { rarity: "ICON", players: 1 }]),
    true,
  );
});
