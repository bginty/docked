import { test, expect } from "@playwright/test";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import { approvedAustralianLineup } from "../../src/core/approved-australian-rules";
import type { SandboxState } from "../../src/core/sport-sandbox";
import type { SlotSelection } from "../../src/core/nfl-seven";

let script: string;
test.beforeAll(async () => {
  script = await bundleCommunityFixture("tests/fixtures/play-owned-ui.tsx");
});
for (const sport of ["afl", "nrl"] as const) {
  test(
    sport + " saves draft picks and updates an entered team on substitution",
    async ({ page }) => {
      const cfg = approvedAustralianLineup(sport);
      const cards = [...cfg.slots, cfg.slots[0]].map((slot, i) => ({
        id: "card" + i,
        player_id: "player" + i,
        name: "Player " + i,
        sport,
        owner_id: "owner",
        status: "active",
        listed: false,
        tier: "CORE",
        position: slot.positions[0],
        serial: 1,
      }));
      const round = {
        id: "round",
        sport,
        name: "Practice",
        season: "2027",
        round: 1,
        locks_at: "2027-03-11",
        rules: { mode: "OPEN" as const, lineup_version: cfg.version },
      };
      const selections = cfg.slots
        .slice(1)
        .map((slot, i) => ({ slot: slot.id, card: cards[i + 1].id }));
      const state: SandboxState = {
        public_play: true,
        user_id: "owner",
        team_name: "Team",
        sport,
        server_time: "2027-03-10",
        cards,
        configurations: { [cfg.version]: cfg },
        competitions: [round],
        entries: [],
        continuity: { established: {}, rollovers: [] },
        drafts: [
          {
            competition_id: "round",
            revision: 1,
            updated_at: "2027-03-09",
            selections,
          },
        ],
      };
      const actions: string[] = [];
      await page.route("https://fixture.invalid/**", async (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === "/script.js")
          return route.fulfill({
            contentType: "application/javascript",
            body: script,
          });
        if (pathname === "/api/play-owned") {
          if (route.request().method() === "POST") {
            const payload = route.request().postDataJSON();
            actions.push(payload.action);
            const updated = "2027-03-10T00:00:0" + actions.length + "Z";
            if (payload.action === "seven_draft") {
              state.drafts[0] = {
                ...state.drafts[0],
                revision: 2,
                updated_at: updated,
                selections: payload.selections,
              };
            } else {
              expect(payload.action).toBe("seven_enter");
              expect(payload.revision).toBe(state.entries[0]?.revision ?? 0);
              const snapshot = payload.selections.map((p: SlotSelection) => ({
                ...cards.find((c) => c.id === p.card),
                slot: p.slot,
                card_id: p.card,
              }));
              state.entries = [
                {
                  competition_id: "round",
                  user_id: "owner",
                  updated_at: updated,
                  revision: payload.revision + 1,
                  snapshot,
                },
              ];
            }
          }
          return route.fulfill({ json: { state } });
        }
        if (pathname === "/fantasy/play")
          return route.fulfill({
            contentType: "text/html",
            body: '<div id="fixture-root"></div><script src="/script.js"></script>',
          });
        return route.fulfill({ status: 404 });
      });
      await page.goto("https://fixture.invalid/fantasy/play");
      const slot = cfg.slots[0].id;
      await page
        .getByRole("button", { name: "Select " + slot, exact: true })
        .click();
      await page
        .getByRole("button", { name: "Select Player 0", exact: true })
        .click();
      await expect(
        page.getByText("Draft saved", { exact: true }),
      ).toBeVisible();
      expect(actions).toEqual(["seven_draft"]);
      await page
        .getByRole("button", { name: "Enter Team", exact: true })
        .click();
      await expect(
        page.getByText("Team entry confirmed", { exact: true }),
      ).toBeVisible();
      await page
        .getByRole("button", {
          name: "Select " + slot + ": Player 0",
          exact: true,
        })
        .click();
      await page
        .getByRole("button", {
          name: "Select Player " + cfg.slots.length,
          exact: true,
        })
        .click();
      await expect.poll(() => state.entries[0].revision).toBe(2);
      expect(actions).toEqual(["seven_draft", "seven_enter", "seven_enter"]);
      await page.reload();
      await expect(
        page.getByRole("button", {
          name: "Select " + slot + ": Player " + cfg.slots.length,
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Save draft", exact: true }),
      ).toHaveCount(0);
    },
  );
}
