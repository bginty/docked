import test from "node:test";
import assert from "node:assert/strict";
import {
  purchaseDisplayedAppleOffer,
  type AppleStoreProduct,
  type AppleStoreSession,
} from "../../src/lib/apple-store-billing";
import { quotedCreditTopUpPlan } from "../../src/core/credit-top-up";
import nativeConfig from "../../ios/App/App/DockedStoreConfiguration.json";
import listing from "../../config/apple-store-product-drafts.json";

const displayed = {
  enabled: true,
  environment: "production",
  member: "member-a",
  accountBinding: "bound-a",
} as const;
const items: AppleStoreProduct[] = listing.products.map((p) => ({
  id: p.suggestedId,
  name: p.credits + " Docked Credits",
  currency: "AUD",
  credits: p.credits,
  price: "A$" + p.targetPriceAUD,
}));
function fixture(session: AppleStoreSession = displayed, available = items) {
  const purchases: unknown[] = [];
  return {
    purchases,
    capabilities: async () => session,
    products: async () => ({ products: available }),
    purchase: async (value: { productId: string; accountBinding: string }) => {
      purchases.push(value);
      return { state: "verified" as const };
    },
  };
}
test("four Australian consumable offers are discoverable by a configured build, and default billing is closed", async () => {
  assert.equal(nativeConfig.enabled, false);
  assert.deepEqual(nativeConfig.products, []);
  assert.deepEqual(
    items.map((p) => [p.credits, p.price]),
    [
      [700, "A$7.00"],
      [1900, "A$19.00"],
      [4900, "A$49.00"],
      [9900, "A$99.00"],
    ],
  );
  assert.deepEqual(
    nativeConfig.releaseProducts,
    Object.fromEntries(items.map((p) => [p.id, p.credits])),
  );
  const store = fixture();
  for (const item of items)
    await purchaseDisplayedAppleOffer(store, displayed, item);
  assert.deepEqual(
    store.purchases,
    items.map((p) => ({
      productId: p.id,
      accountBinding: displayed.accountBinding,
    })),
  );
});
test("account or environment changes, a disabled session, vanished offers and changed prices prevent checkout", async () => {
  for (const store of [
    fixture({ enabled: false }),
    fixture({ ...displayed, environment: "test" }),
    fixture({ ...displayed, member: "member-b" }),
    fixture({ ...displayed, accountBinding: "bound-b" }),
    fixture(displayed, []),
    fixture(displayed, [{ ...items[0], price: "A$7.99" }]),
    fixture(displayed, [{ ...items[0], credits: 1900 }]),
    fixture(displayed, [items[0], items[0]]),
  ]) {
    await assert.rejects(
      purchaseDisplayedAppleOffer(store, displayed, items[0]),
    );
    assert.deepEqual(store.purchases, []);
  }
});
test("suggested top-up follows the actual available pack quote", () => {
  const sizes = items.map((p) => p.credits);
  assert.deepEqual(quotedCreditTopUpPlan(4900, 0, sizes), {
    amounts: [4900],
    remaining: 0,
  });
  assert.deepEqual(quotedCreditTopUpPlan(700, 700, sizes), {
    amounts: [],
    remaining: 0,
  });
  assert.equal(quotedCreditTopUpPlan(-1, 0, sizes), null);
});
