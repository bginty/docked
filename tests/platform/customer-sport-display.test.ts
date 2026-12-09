import { test } from "node:test";
import assert from "node:assert/strict";
import { customerSports, packSportId, sportDisplayName, sportDisplayText } from "../../src/core/customer-sports";
import { finishedFoilPack, foilArtworkVariants } from "../../src/core/foil-pack-artwork";
import { packShopHref, packTitle } from "../../src/core/pack-presentation";

test("display names preserve bookmarks and legacy pack artwork identities", () => {
  assert.deepEqual(customerSports.map(sportDisplayName), ["American Football", "Aussie Rules", "Rugby League"]);
  for (const [id, old] of [["nfl", "Gridiron"], ["afl", "Footy"], ["nrl", "Rugby"]] as const) {
    const label = sportDisplayName(id);
    assert.equal(sportDisplayName(old), label);
    for (const name of [old, id.toUpperCase(), label, label.toUpperCase()]) {
      const pack = name + " Premium Pack";
      assert.equal(packSportId(pack), id);
      assert.equal(sportDisplayText(pack), label + " Premium Pack");
    }
  }
  assert.equal(packSportId("football"), undefined);
  assert.equal(packSportId("rugbyball"), undefined);
  assert.equal(sportDisplayText("Rugby League Practice"), "Rugby League Practice");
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
