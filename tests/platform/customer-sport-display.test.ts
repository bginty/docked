import { test } from "node:test";
import assert from "node:assert/strict";
import { customerSports, sportDisplayName, sportDisplayText } from "../../src/core/customer-sports";
import { finishedFoilPack, foilArtworkVariants } from "../../src/core/foil-pack-artwork";
import { packShopHref, packTitle } from "../../src/core/pack-presentation";

test("display names preserve bookmarks and legacy pack artwork identities", () => {
  assert.deepEqual(customerSports.map(sportDisplayName), ["Gridiron", "Footy", "Rugby"]);
  for (const { sport, tier, count } of foilArtworkVariants) {
    const label = sportDisplayName(sport);
    const options = { premium: tier === "PREMIUM", core: tier === "STARTER", count };
    const name = `${sport.toUpperCase()} ${tier} Pack`;
    const old = finishedFoilPack({ name, ...options });
    const renamed = finishedFoilPack({ name: sportDisplayText(name), ...options });
    assert.deepEqual(renamed, old);
    assert.ok(old);
    assert.ok(old.label.includes(label));
    assert.ok(old.src.includes(`-${sport}-`));
    assert.equal(packTitle({ name }), `${label} ${tier} Pack`);
    assert.equal(new URL(packShopHref(sport), "https://docked.com.au").searchParams.get("sport"), sport);
  }
  assert.equal(finishedFoilPack({ name: "Footy 9", sport: "basketball" }), null);
});
