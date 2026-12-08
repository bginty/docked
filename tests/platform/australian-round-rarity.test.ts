import assert from "node:assert/strict";
import { test } from "node:test";
import { rarities, rarityRule } from "../../src/core/card-rarity";
import {
  createPeriod,
  importStatistics,
  lockTeams,
  results,
  saveTeam,
} from "../../src/core/scoring-engine";
import {
  savedSportEventRules,
  sportEventRules,
} from "../../src/core/sport-event-rules";
import { scenarioTimes as times } from "../../src/core/scoring-synthetic";

for (const sport of ["afl", "nrl"] as const) {
  for (const mode of ["OPEN", "SALARY_CAP"] as const) {
    test(`${sport} ${mode}: locked card rarities score once; saved base-only rounds keep their scores`, () => {
      const current = sportEventRules(sport);
      const legacy = savedSportEventRules(
        sport,
        sport === "afl" ? "docked-afl-22-events-v1" : "docked-nrl-events-v1",
      );
      assert.ok(legacy);
      assert.deepEqual(savedSportEventRules(sport, current.version), current);
      assert.equal(savedSportEventRules(sport, "unknown"), null);
      assert.deepEqual(current.weights, legacy.weights);
      for (const rules of [current, legacy]) {
        const catalog = rules.slots.map((slot, i) => ({
          cardId: `card-${i}`,
          playerId: `player-${i}`,
          owner: "home",
          eligible: true,
          sport,
          position: slot.positions[0],
          rarity: rarities[i % rarities.length],
        }));
        const fixture = {
          id: `sim:${sport}:game`,
          scheduledAt: times.lock,
          playerIds: catalog.map((c) => c.playerId),
        };
        let state = createPeriod(
          {
            id: `sim:${sport}:round`,
            sport,
            competitionMode: mode,
            label: "Test round",
            rules,
            locksAt: times.lock,
            fixtures: [fixture],
          },
          times.created,
        );
        state = saveTeam(
          state,
          "home",
          "Home",
          catalog.map((c) => c.cardId),
          catalog,
          times.save,
        );
        if (rules === current) {
          assert.throws(() =>
            lockTeams(
              state,
              catalog.map((c, i) => (i === 0 ? { ...c, rarity: "ICON" } : c)),
              times.lock,
            ),
          );
        }
        state = lockTeams(state, catalog, times.lock);
        const players = catalog.map((c) => ({
          playerId: c.playerId,
          availability: "complete",
          stats: {
            ...Object.fromEntries(
              Object.keys(rules.weights).map((k) => [k, 0]),
            ),
            ...(sport === "afl" ? { kicks: 25 } : { tackles: 50 }),
          },
        }));
        const source = {
          fixtureId: fixture.id,
          sport,
          provider: "docked-synthetic-v1",
          simulated: true,
          revision: 1,
          status: "completed",
          observedAt: times.initial,
          endedAt: times.ended,
          players,
        };
        const reviewer = { id: "reviewer", role: "reviewer" } as const;
        state = importStatistics(state, source, reviewer, times.initial);
        // Reprocessing the same final game must not compound the multiplier.
        state = importStatistics(state, source, reviewer, times.initial);
        const [team] = results(state).rows;
        const expected: number[] = catalog.map((c): number =>
          rules === legacy ? 5000 : 500 * rarityRule(c.rarity).multiplierTenths,
        );
        assert.deepEqual(
          team.players.map((p) => p.centipoints),
          expected,
        );
        assert.equal(
          team.centipoints,
          expected.reduce((sum, n) => sum + n, 0),
        );
        assert.ok(
          team.players.every((p) => p.matches[0].score?.centipoints === 5000),
        );
      }
    });
  }
}
