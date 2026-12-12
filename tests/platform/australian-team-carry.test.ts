import test from "node:test";
import assert from "node:assert/strict";
import { approvedAustralianLineup } from "../../src/core/approved-australian-rules";
import type { SandboxCard, SandboxState } from "../../src/core/sport-sandbox";
import { previousAustralianPicks } from "../../src/core/sport-lineup-view";

for (const sport of ["afl", "nrl"] as const) {
  for (const mode of ["OPEN", "CORE_ONLY"] as const) test(
    `${sport} ${mode}` +
      " reuses owned cards and round-specific free players only within the member's format and season",
    () => {
      const config = approvedAustralianLineup(sport);
      const target = {
        id: "next",
        round: 3,
        sport,
        season: "2027",
        name: "Practice",
        locks_at: "2027-04-01",
        rules: { mode, lineup_version: config.version },
      };
      const base: SandboxCard = {
        id: "collectible",
        owner_id: "member",
        sport,
        player_id: "one",
        name: "One",
        tier: "CORE",
        serial: 1,
        status: "active",
        listed: false,
        position: config.slots[0].positions[0],
      };
      const priorFree: SandboxCard = {
        ...base,
        id: "old-free",
        player_id: "two",
        name: "Two",
        inventory_source: "public-free-core-v1",
        position: config.slots[1].positions[0],
      };
      const missing = {
        ...base,
        id: "sold",
        player_id: "three",
        position: config.slots[2].positions[0],
      };
      const prior = { ...target, id: "prior", round: 1 };
      const wrongFormat = {
        ...target,
        id: "other",
        round: 2,
        rules: { ...target.rules, mode: "SALARY_CAP" as const },
      };
      const wrongSeason = {
        ...target,
        id: "oldseason",
        round: 2,
        season: "2026",
      };
      const snapshot = [base, priorFree, missing].map((c, i) => ({
        ...c,
        card_id: c.id,
        slot: config.slots[i].id,
      }));
      const entry = {
        competition_id: "prior",
        user_id: "member",
        revision: 1,
        updated_at: "2027-03-01",
        snapshot,
      };
      const state: SandboxState = {
        public_play: true,
        user_id: "member",
        sport,
        server_time: "2027-03-20",
        team_name: "Example",
        cards: [
          base,
          { ...priorFree, id: "new-free", eligible_competition_ids: ["next"] },
          { ...missing, owner_id: "another" },
        ],
        configurations: { [config.version]: config },
        competitions: [prior, wrongFormat, wrongSeason, target],
        drafts: [],
        entries: [
          entry,
          { ...entry, competition_id: "other", snapshot: [] },
          { ...entry, competition_id: "oldseason", snapshot: [] },
          { ...entry, user_id: "someone-else", snapshot: [] },
        ],
        continuity: { established: {}, rollovers: [] },
      };
      assert.deepEqual(previousAustralianPicks(state, target), [
        { slot: config.slots[0].id, card: "collectible" },
        { slot: config.slots[1].id, card: "new-free" },
      ]);
      state.cards[0].listed = true;
      assert.deepEqual(previousAustralianPicks(state, target), [
        { slot: config.slots[1].id, card: "new-free" },
      ]);
    },
  );
}
