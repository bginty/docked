import test from "node:test";
import assert from "node:assert/strict";
import { aflJersey, aflJerseys } from "../../src/core/afl-jerseys";
import { teamColourCatalogue } from "../../src/core/sport-team-colours";
import { jerseyPresentation } from "../../src/core/card-presentation";

test("all 18 Aussie Rules clubs resolve to distinct guernseys through their existing aliases", () => {
  const teams = teamColourCatalogue.filter(team => team.sport === "afl");
  assert.deepEqual(Object.keys(aflJerseys).sort(), teams.map(t => t.key).sort());
  assert.equal(teams.length, 18);
  const designs = new Set<string>();
  for (const team of teams) {
    const kit = aflJersey(team.key)!;
    designs.add(JSON.stringify([kit.body, kit.panels]));
    for (const alias of [team.id, team.key, team.name, ...team.aliases])
      assert.deepEqual(aflJersey(alias), kit);
  }
  assert.equal(designs.size, 18);
  assert.equal(aflJersey("Melbourne suburbs"), undefined);
  assert.equal(aflJersey("afl:unknown"), undefined);
});

test("the shared sashes and stripes use the correct colours for each club", () => {
  const essendon = aflJerseys.ESS.panels[0], richmond = aflJerseys.RIC.panels[0];
  assert.equal(essendon.d, richmond.d);
  assert.equal(essendon.fill, "#e40c26");
  assert.equal(richmond.fill, "#ffca19");
  assert.equal(aflJerseys.COL.panels[0].d, aflJerseys.NME.panels[0].d);
  assert.equal(aflJerseys.HAW.panels[0].d, aflJerseys.NME.panels[0].d);
  assert.equal(aflJerseys.BRI.body, "#700927");
  assert.equal(aflJerseys.STK.panels.length, 2);
});

test("player numbers still require verified metadata", () => {
  for (const n of [0, 1, 9, 23, 99])
    assert.equal(jerseyPresentation({ sport: "afl", verifiedJerseyNumber: n }).number, String(n));
  assert.equal(jerseyPresentation({ sport: "afl", shirt: 23 }).number, "—");
  assert.equal(jerseyPresentation({ sport: "nrl", shirt: 1 }).number, "—");
  assert.deepEqual(
    jerseyPresentation({ sport: "nfl", team: "HOU", verifiedJerseyNumber: 5 }),
    { primary: "#03202f", accent: "#a71930", number: "5" },
  );
});
