import assert from "node:assert/strict";
import test from "node:test";
import {
  preparePool,
  rehearsalSql,
} from "../../scripts/australian-pool-2027/prepare";
import manifest from "../../scripts/australian-pool-2027/pool.json";
import { australian2027Lineup } from "../../src/core/approved-australian-rules";
import { autoSelect } from "../../src/core/lineup-auto-select";
import { sevenIssues } from "../../src/core/nfl-seven";
import { nrlJersey } from "../../src/core/nrl-jerseys";
import { sportEventRules } from "../../src/core/sport-event-rules";
import { lockRarity, validateLineup } from "../../src/core/scoring-v1";
import { commercialCard } from "../../src/core/commercial-presentation";

test("master lists, transfers and unresolved rows stay distinct", () => {
  const { prepared, queue } = preparePool();
  assert.equal(prepared.length, 854 + 12);
  assert.equal(queue.length, 419 + 5 + 20);
  assert.equal(prepared.filter((x) => x.action === "transfer").length, 9);
  assert.equal(
    prepared.find((x) => x.name === "Elijah Salesa-Leaumoana")?.team,
    "Gold Coast Titans",
  );
  assert.equal(queue.filter((x) => x.team === "Perth Bears").length, 28);
  assert.equal(queue.filter((x) => x.positions.includes("HOK")).length, 44);
  assert.equal(nrlJersey("Perth Bears")?.key, "PER");
  for (const [sport, total, dual] of [
    ["afl", 785, 109],
    ["nrl", 493, 23],
  ] as const) {
    const rows = manifest.players.filter(
      (x) => x.sport === sport && x.positions.length,
    );
    assert.equal(rows.length, total);
    assert.equal(new Set(rows.map((x) => x.team)).size, 18);
    assert.equal(rows.filter((x) => x.positions.length === 2).length, dual);
  }
  assert.match(rehearsalSql(), /rollback;$/);
  const x = queue.find((x) => x.name === "Tyson Smoothy")!;
  const link = {
    sport: "nrl" as const,
    name: x.name,
    row: x.row!,
    team: x.team,
    playerId: "00000000-0000-4000-8000-000000000001",
    verifiedPositions: ["HOK"],
    officialUrl: "https://www.perthbears.com.au/team/",
  };
  assert.equal(preparePool([link]).queue.length, queue.length - 1);
  assert.throws(() => preparePool([{ ...link, verifiedPositions: ["EDG"] }]));
  assert.throws(() => preparePool([{ ...link, playerId: prepared[0].id }]));
  assert.throws(() =>
    preparePool([{ ...link, officialUrl: "https://example.invalid/" }]),
  );
});

for (const sport of ["afl", "nrl"] as const)
  test(
    sport + " secondary position, auto fill and lock use the season shape",
    () => {
      const cfg = australian2027Lineup(sport);
      const rules = sportEventRules(sport, cfg.version);
      const old = sportEventRules(sport);
      assert.deepEqual(rules.weights, old.weights);
      assert.deepEqual(rules.slots, cfg.slots);
      const inventory = cfg.slots.map(({ positions, id }, i) => {
        const alt = sport === "afl" ? "MID" : "CTR";
        const p = id === "FLEX1" ? "HOK" : positions[0];
        return {
          id,
          player_id: String(i),
          sport,
          listed: false,
          tier: "CORE",
          status: "active",
          position: i === 0 ? alt : p,
          eligible_positions: i === 0 ? [alt, p] : [p],
          value: i,
        };
      });
      const cards = inventory.map((c) => ({
        cardId: c.id,
        playerId: c.player_id,
        position: c.position,
        eligiblePositions: c.eligible_positions,
        ...lockRarity(rules, {
          cardId: c.id,
          playerId: c.player_id,
          position: c.position,
          rarity: "CORE",
        }),
      }));
      validateLineup(rules, cards);
      assert.throws(() => validateLineup(old, cards));
      for (const mode of ["CORE_ONLY", "SALARY_CAP", "OPEN"] as const) {
        const { picks } = autoSelect(inventory, mode, [], cfg);
        assert.equal(picks.length, cfg.slots.length);
        assert.deepEqual(
          sevenIssues(mode, picks, inventory, true, cfg).errors,
          [],
        );
      }
    },
  );

test("only season-qualified positions reach the collectible face", () => {
  const snapshot = {
    name: "Fixture",
    team: "Carlton",
    position: "DEF",
    eligiblePositions: ["DEF", "FWD"],
    season: "2027",
    colour: "#123456",
    verifiedJerseyNumber: null,
    status: "active",
    synthetic: true,
  };
  const row = {
    id: "card",
    definition: "edition",
    serial: 1,
    sport: "afl" as const,
    player_id: "player",
    rarity: "RARE",
    lifetime_cap: 5000,
    snapshot,
  };
  assert.equal(commercialCard(row).eligible_positions, undefined);
  assert.deepEqual(
    commercialCard({
      ...row,
      snapshot: { ...snapshot, eligible_positions: ["DEF", "MID"] },
    }).eligible_positions,
    ["DEF", "MID"],
  );
});
import { prepareDormantBatch } from "../../scripts/australian-pool-2027/dormant";
import review from "../../scripts/australian-pool-2027/review-20261218.json";

test("reviewed positions stay ordered and the nine holds cannot be bound", () => {
  const inputs = review.map((r, i) => ({
    sport: r.sport as "afl" | "nrl",
    name: r.name,
    team: r.team,
    row: r.row,
    verifiedPositions: r.positions,
    playerId: manifest.players.find(p => p.sport === r.sport && p.row === r.row)?.playerId ??
      "00000000-0000-4000-8000-" + String(i).padStart(12, "0"),
    officialUrl: r.sport === "afl" ? "https://www.afl.com.au/" : "https://www.nrl.com/",
  }));
  const eligible = inputs.filter((_, i) => review[i].decision === "stage");
  assert.equal(inputs.length, 48);
  assert.equal(eligible.length, 39);
  for (const x of inputs.filter(x => !eligible.includes(x)))
    assert.throws(() => preparePool([x]), /Held/);
  const smith = eligible.find(x => x.name === "Malachi Smith")!;
  const { prepared } = preparePool(eligible);
  assert.deepEqual(prepared.find(p => p.id === smith.playerId)?.positions, ["MID", "HOK"]);
  assert.throws(() => preparePool([{ ...smith, verifiedPositions: ["HOK", "MID"] }]));
  assert.throws(() => preparePool([smith, smith]));
  assert.throws(() => preparePool([{ ...smith, team: "Perth Bears" }]));
});

test("only the reviewed Sydney profile can pass the Max King namesake check", () => {
  const request = "00000000-0000-4000-8000-000000000123";
  const row = {
    sport: "afl" as const, row: 676, team: "Sydney", name: "Max King",
    playerId: "00000000-0000-4000-8000-000000000002",
    provider: "afl-public-profile", providerId: "12441",
    officialUrl: "https://www.sydneyswans.com.au/news/1931489/2025-telstra-afl-draft-pick-49-max-king",
    checkedAt: "2026-12-17T00:00:00Z", effectiveAt: "2026-12-17T00:00:00Z",
    sourceHash: "b".repeat(64), license: "fixture",
    verification: "Only for the isolated fixture", verifiedPositions: ["FWD"],
  };
  assert.equal(prepareDormantBatch(request, [row]).confirmed, false);
  for (const change of [
    { providerId: "1950" },
    { playerId: "082f9e73-6441-4ab9-ad88-b195179a3b6e" },
    { officialUrl: "https://www.afl.com.au/" },
  ]) assert.throws(() => prepareDormantBatch(request, [{ ...row, ...change }]));
});

test("candidate intake requires independent evidence and never submits or confirms the batch", () => {
  const p = manifest.players.find((x) => x.name === "Tyson Smoothy")!;
  const request = "00000000-0000-4000-8000-000000000123";
  const row = {
    sport: "nrl" as const,
    row: p.row!,
    team: p.team,
    name: p.name,
    playerId: "00000000-0000-4000-8000-000000000002",
    provider: "fixture",
    providerId: "test-only",
    checkedAt: "2026-12-17T00:00:00Z",
    effectiveAt: "2026-12-17T00:00:00Z",
    officialUrl: "https://www.perthbears.com.au/team/",
    sourceHash: "b".repeat(64),
    license: "fixture",
    verification: "Only for the isolated fixture",
    verifiedPositions: ["HOK"],
  };
  const draft = prepareDormantBatch(request, [row]);
  assert.equal(draft.confirmed, false);
  assert.equal(
    draft.changes[0].candidate?.source.permanentIssuanceEligible,
    false,
  );
  assert.throws(() =>
    prepareDormantBatch(request, [{ ...row, providerId: "" }]),
  );
  assert.throws(() =>
    prepareDormantBatch(request, [{ ...row, verifiedPositions: ["HLF"] }]),
  );
  assert.throws(() =>
    prepareDormantBatch(request, [
      { ...row, officialUrl: "https://perthbears.com.au.example.org" },
    ]),
  );
});
