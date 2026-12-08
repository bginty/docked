import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  customerSportNames,
  customerSports,
} from "../../src/core/customer-sports";
import { HowToPlay } from "../../src/components/how-to-play";
import { approvedAustralianLineup } from "../../src/core/approved-australian-rules";
import { nflSeven } from "../../src/core/nfl-seven";
import { sportEventRules } from "../../src/core/sport-event-rules";

for (const sport of customerSports) {
  test(`${customerSportNames[sport]} guide matches the playable lineup and entry flow`, () => {
    const html = renderToStaticMarkup(createElement(HowToPlay, { sport }));
    const config = sport === "nfl" ? nflSeven : approvedAustralianLineup(sport);
    assert.ok(html.includes(`<p>${customerSportNames[sport]}</p>`));
    assert.ok(html.includes(`standard-${sport}-9-240.webp`));
    assert.ok(html.includes("daily-core/core-foil.webp"));
    assert.equal([...html.matchAll(/<li>/g)].length, 6);
    assert.equal([...html.matchAll(/<summary>/g)].length, 7);
    const position = { afl: "FWD", nfl: "QB", nrl: "WFB" }[sport];
    assert.ok(html.includes(`<b>${position}</b>`));
    assert.ok(html.includes(`$${config.salaryCap.toLocaleString("en-AU")}`));
    assert.ok(html.includes(`${config.slots.length} positions.`));
    assert.match(html, /24-hour timer/);
    assert.match(html, /different copy in each format/);
    if (sport === "nfl") {
      assert.match(
        html,
        /1 quarterback, 2 running backs, 2 wide receivers, 1 tight end and 1 Flex/,
      );
      assert.match(html, /Yes, in both All Star and Traditional\./);
      assert.match(html, /Legendary card earns 70 \(1\.4×\)/);
      assert.match(html, /Round 14 team saved/);
      assert.match(html, /each empty position scores zero/);
      assert.match(html, /Everyone locks at the first kickoff/);
    } else {
      assert.ok(
        html.includes(
          sport === "afl"
            ? "6 backs, 8 midfielders, 6 forwards and 2 rucks"
            : "2 fullbacks or wings, 2 centres, 2 halves, 3 edge forwards, 3 middle forwards and 1 Flex",
        ),
      );
      assert.equal(sportEventRules(sport).rarityVersion, undefined);
      assert.ok(html.includes(`Under the current ${customerSportNames[sport]} rules, every rarity scores the same.`));
      assert.match(html, /you get 50 with their Core card or their Legendary card/);
      assert.match(html, /Team entry confirmed/);
      assert.match(
        html,
        new RegExp(`fill all ${config.slots.length} positions`),
      );
    }
    for (const route of ["play", "scoring/how-it-works", "prizes", "results"]) {
      assert.ok(html.includes(`href="/fantasy/${route}?sport=${sport}"`));
    }
  });
}
