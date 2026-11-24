import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PublicGameplay } from "../../src/components/public-gameplay";
import { PublicClubhouse } from "../../src/components/public-clubhouse";
import {
  prizeWeek,
  prizeEdit,
  sydneyWeekStart,
  weeklyPrizeDraft,
} from "../../src/core/weekly-prize-plans";

test("each supported sport starts with the same three Premium pack placements and preserves an existing Owner draft", () => {
  for (const sport of ["afl", "nfl", "nrl"] as const) {
    const empty = { revision: 0, description: "" };
    const draft = weeklyPrizeDraft(sport, empty);
    assert.deepEqual(draft.split("\n"), [
      `1st place: one ${sport.toUpperCase()} Premium 9-card pack`,
      `2nd place: one ${sport.toUpperCase()} Premium 3-card pack`,
      `3rd place: one ${sport.toUpperCase()} Premium 1-card pack`,
    ]);
    assert.ok(prizeEdit.safeParse({ revision: 0, description: draft }).success);
    assert.equal(empty.description, "");
    assert.equal(weeklyPrizeDraft(sport, { revision: 3, description: "Saved by the other Owner" }), "Saved by the other Owner");
  }
});
test("Sydney competition week crosses Monday correctly in standard time and daylight saving", () => {
  assert.equal(sydneyWeekStart(new Date("2026-11-22T12:59:59Z")), "2026-11-16");
  assert.equal(sydneyWeekStart(new Date("2026-11-22T13:00:00Z")), "2026-11-23");
  assert.equal(sydneyWeekStart(new Date("2026-06-07T13:59:59Z")), "2026-06-01");
  assert.equal(sydneyWeekStart(new Date("2026-06-07T14:00:00Z")), "2026-06-08");
});

test("weekly plans accept both supported formats and reject invalid weeks and descriptions", () => {
  for (const sport of ["afl", "nfl", "nrl"])
    for (const mode of ["SALARY_CAP", "OPEN"])
      assert.ok(
        prizeWeek.safeParse({ sport, mode, week: "2026-11-23" }).success,
      );
  for (const week of ["2026-11-21", "2026-02-30", ""])
    assert.equal(
      prizeWeek.safeParse({ sport: "afl", mode: "OPEN", week }).success,
      false,
    );
  assert.equal(
    prizeEdit.safeParse({ revision: 0, description: " " }).success,
    false,
  );
  assert.equal(
    prizeEdit.safeParse({ revision: -1, description: "Cards" }).success,
    false,
  );
});
test("all three clubhouses link to member Rankings and Prizes without advertising a payable award in Practice", () => {
  for (const sport of ["afl", "nfl", "nrl"] as const) {
    const clubhouse = renderToStaticMarkup(
      createElement(PublicClubhouse, { sport }),
    );
    assert.ok(clubhouse.includes(`/fantasy/results?sport=${sport}`));
    assert.ok(clubhouse.includes(`/fantasy/prizes?sport=${sport}`));
    const prizes = renderToStaticMarkup(
      createElement(PublicGameplay, { sport, surface: "prizes" }),
    );
    assert.ok(prizes.includes(`${sport.toUpperCase()} weekly prizes`));
    assert.ok(prizes.includes("No weekly prize is open."));
    assert.ok(prizes.includes(`href="/fantasy/results?sport=${sport}"`));
    assert.doesNotMatch(
      prizes,
      /Upcoming prize|claim prize|Preview\/Test Prize|\/admin\/|Premium|1st place|2nd place|3rd place/i,
    );
  }
});
