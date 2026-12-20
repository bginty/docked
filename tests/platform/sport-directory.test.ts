import assert from "node:assert/strict";
import test from "node:test";
import {
  matchesSport, permittedSports, pinnedSports, quickSports, sportRegistry, togglePin,
} from "../../src/core/sport-directory";

test("the directory respects customer permissions, launch scope and aliases", () => {
  const ids = (allowed: string[], customer: boolean) => permittedSports(allowed, customer).map(s => s.id);
  assert.deepEqual(ids(["afl", "basketball", "football", "nrl"], true), ["afl", "nrl"]);
  assert.deepEqual(ids(["basketball", "nrl"], false), ["nfl", "nrl"]);
  assert.deepEqual(ids([], true), []);
  assert.deepEqual(sportRegistry.map(s => s.short), ["NFL", "AFL", "NRL"]);
  for (const [query, id] of [[" aFl ", "afl"], ["Australian rules", "afl"], ["footy", "afl"],
    ["Gridiron", "nfl"], ["American foot", "nfl"], ["rugby-league", "nrl"]])
    assert.deepEqual(sportRegistry.filter(s => matchesSport(s, query)).map(s => s.id), [id]);
  assert.equal(sportRegistry.some(s => matchesSport(s, "NBA")), false);
});

test("only an explicit replacement changes a full set and keeps the chosen slot", () => {
  const ids = Array.from({ length: 25 }, (_, i) => "sport-" + i);
  const defaults = ids.slice(0, 3);
  assert.deepEqual(pinnedSports(ids, null), defaults);
  assert.deepEqual(pinnedSports(ids, []), []);
  assert.equal(togglePin(defaults, ids[4]), null);
  assert.deepEqual(togglePin(defaults, ids[4], ids[1]), [ids[0], ids[4], ids[2]]);
  assert.deepEqual(quickSports(ids, defaults, [ids[4]], ids[4]), [ids[0], ids[1], ids[4]]);
  assert.deepEqual(quickSports(ids, defaults, [ids[4]], ids[1]), ids.slice(0, 3));
  const fewer = togglePin(defaults, ids[1])!;
  assert.deepEqual(quickSports(ids, fewer, ["hidden", ids[7]], ids[7]), [ids[0], ids[2], ids[7]]);
  assert.deepEqual(togglePin(fewer, ids[7]), [ids[0], ids[2], ids[7]]);
  assert.deepEqual(defaults, ids.slice(0, 3));
});
