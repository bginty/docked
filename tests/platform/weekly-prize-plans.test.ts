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
} from "../../src/core/weekly-prize-plans";
import { openingRoundPrizes, prizesForPeriod } from "../../src/core/opening-round-prizes";
import { sportDisplayName } from "../../src/core/customer-sports";

test("each 2027 opening round has five individual places in each format and its own prize pool", () => {
  let totalAud = 0,
    premium = 0,
    standard = 0;
  for (const sport of ["afl", "nrl"] as const) {
    assert.deepEqual(openingRoundPrizes(sport, 2026, 1), []);
    assert.deepEqual(openingRoundPrizes(sport, 2027, 2), []);
    const groups = openingRoundPrizes(sport, 2027, 1);
    assert.deepEqual(
      groups.map((g) => g.format),
      ["All Star", "Traditional", "Core"],
    );
    assert.deepEqual(groups[2], prizesForPeriod(sport, 2027, "weekly")[2]);
    for (const g of groups.slice(0, 2)) {
      assert.equal(g.cardsPerPack, 9);
      const individual = g.placements.flatMap((p) =>
        Array.from({ length: p.last - p.first + 1 }, (_, i) => [
          p.first + i,
          p.aud,
          p.packs,
        ]),
      );
      const allStar = g.format === "All Star";
      assert.equal(g.tier, allStar ? "Premium" : "Standard");
      assert.deepEqual(individual, [
        [1, allStar ? 3500 : 2500, 0],
        [2, allStar ? 500 : 250, 5],
        [3, 0, 5],
        [4, 0, 5],
        [5, 0, 5],
      ]);
      for (const [, aud, packs] of individual) {
        totalAud += aud;
        if (allStar) premium += packs;
        else standard += packs;
      }
    }
  }
  assert.deepEqual(openingRoundPrizes("nfl", 2027, 1), []);
  assert.deepEqual([totalAud, premium, standard], [13500, 40, 40]);
});
test("weekly packs and cash prizes and the season podium apply per sport in 2027", () => {
  for (const sport of ["afl", "nrl"] as const) {
    for (const period of ["weekly", "season"] as const) {
      const groups = prizesForPeriod(sport, 2027, period);
      assert.deepEqual(
        groups.map((g) => [g.format, g.tier, g.cardsPerPack, g.placements.map((p) => [p.first, p.last, p.aud, p.packs])]),
        period === "weekly"
          ? [
              ["All Star", "Premium", 9, [[1, 1, 750, 5], [2, 2, 300, 2], [3, 5, 0, 1]]],
              ["Traditional", "Standard", 9, [[1, 1, 250, 5], [2, 2, 100, 5], [3, 5, 0, 3]]],
              ["Core", "Standard", 9, [[1, 1, 0, 3], [2, 2, 0, 2], [3, 10, 0, 1]]],
            ]
          : [
              ["All Star", "Premium", 9, [[1, 1, 5000, 0], [2, 2, 750, 0], [3, 3, 500, 0]]],
              ["Traditional", "Standard", 9, [[1, 1, 1500, 0], [2, 2, 250, 0], [3, 3, 150, 0]]],
            ],
      );
      assert.deepEqual(prizesForPeriod(sport, 2026, period), []);
      assert.deepEqual(prizesForPeriod("nfl", 2027, period), []);
    }
  }
});
test("Core awards thirteen Standard nines across ten places per sport", () => {
  for (const sport of ["afl", "nrl"] as const) {
    const core = prizesForPeriod(sport, 2027, "weekly").find(g => g.format === "Core")!;
    const awards = core.placements.flatMap(p => Array.from({ length: p.last-p.first+1 }, () => [p.packs, p.tier ?? core.tier, p.cardsPerPack ?? core.cardsPerPack]));
    assert.deepEqual(awards, [3, 2, ...Array(8).fill(1)].map(n => [n, "Standard", 9]));
    assert.ok(prizeWeek.safeParse({sport, mode:"CORE_ONLY",week:"2027-04-05"}).success);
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
test("Play labels the competition choices between the clubhouse links and My team", () => {
  for (const sport of ["afl", "nrl", "nfl"] as const) {
    const play = renderToStaticMarkup(
      createElement(PublicGameplay, { sport, surface: "play" }),
    );
    assert.equal(play.match(/Choose a competition/g)?.length, 1);
    assert.match(play, /<\/nav><div id="play-competition-label"[^>]*>Choose a competition<\/div>/);
    if (sport !== "nfl") {
      assert.match(play, /Choose a competition[\s\S]*aria-labelledby="play-competition-label"[\s\S]*>Core<\/button>[\s\S]*>Traditional<\/button>[\s\S]*>All Star<\/button>[\s\S]*>My team<\/h2>/);
    }
  }
});

test("all three clubhouses link to member Rankings and Prizes without advertising a payable award in Practice", () => {
  for (const sport of ["afl", "nfl", "nrl"] as const) {
    const clubhouse = renderToStaticMarkup(
      createElement(PublicClubhouse, { sport }),
    ).replace(/<span class="customer-light-icon"[^>]*>[\s\S]*?<\/span>/g, "");
    assert.equal([...clubhouse.matchAll(/<a\b/g)].length, 3);
    assert.ok(clubhouse.includes(`href="/fantasy/how-to-play?sport=${sport}">How to play</a>`));
    assert.doesNotMatch(
      clubhouse,
      /Browse your collection|Browse packs|My packs|My Cards|Docked Credits/i,
    );
    assert.ok(
      clubhouse.includes(
        `href="/fantasy/results?sport=${sport}">Leaderboard</a>`,
      ),
    );
    assert.ok(
      clubhouse.includes(`href="/fantasy/prizes?sport=${sport}">Prizes</a>`),
    );
    const prizes = renderToStaticMarkup(
      createElement(PublicGameplay, { sport, surface: "prizes" }),
    );
    const name = sportDisplayName(sport);
    assert.doesNotMatch(prizes, /Choose a competition/);
    assert.ok(prizes.includes(`${name} prizes`));
    if (sport === "nfl") {
      assert.match(prizes, /Week 15 · 2026/);
      assert.match(prizes, /Traditional<\/h3>/);
      assert.doesNotMatch(prizes, /aria-label="Prize period"|2027|All Star|Core|Practice|\$[\d,]+/);
      const places = prizes.split('class="round-prizes-placement"').slice(1);
      assert.deepEqual(places.map(p => Array.from(p.matchAll(/role="img" aria-label="([^"]+)"/g), m => m[1])), [
        ["1 Premium 9-card pack", "plus 3 Standard 9-card packs"],
        ["1 Premium 1-card pack", "plus 3 Standard 9-card packs"],
        ["3 Standard 9-card packs"],
      ]);
      assert.match(places[0], /premium-nfl-9-240.webp/);
      assert.match(places[1], /premium-nfl-1-240.webp/);
      for (const place of places) assert.match(place, /standard-nfl-9-240.webp/);
    } else {
      const prizeText = prizes.replace(/<[^>]*>/g, "");
      assert.doesNotMatch(prizeText, /A\$/);
      assert.ok(prizeText.includes(`${name} 2027 · Round 1`));
      assert.match(prizes, /aria-pressed="true">Round 1</);
      assert.match(prizes, /aria-pressed="false">Weekly</);
      assert.match(prizes, /aria-pressed="false">Season</);
      assert.ok(
        prizes.includes("Entries are closed. Practice results earn no prizes."),
      );
      for (const amount of [
        "$3,500",
        "$500+ 5 ×",
        "$2,500",
        "$250+ 5 ×",
        "3rd–5th, each5 ×",
      ])
        assert.ok(prizeText.includes(amount), amount);
      for (const tier of ["Premium", "Standard"]) {
        const label = `plus 5 ${tier} 9-card packs`;
        assert.ok(prizes.includes(`role="img" aria-label="${label}"`));
        assert.ok(prizes.includes(`role="img" aria-label="5 ${tier} 9-card packs"`));
        assert.ok(!prizeText.includes(`5 ${tier} 9-card packs`));
        assert.ok(!prizeText.includes(`${tier} · 9 cards each`));
        assert.ok(prizes.includes(`${tier.toLowerCase()}-${sport}-9-240.webp`));
      }
    }
    assert.ok(prizes.includes(`href="/fantasy/results?sport=${sport}"`));
    assert.doesNotMatch(
      prizes,
      /Upcoming prize|claim prize|Preview\/Test Prize|\/admin\/|Owner draft|Docked Credits|cash prize/i,
    );
  }
});
