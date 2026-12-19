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
    assert.match(html, /Picking players costs no [^<]+Credits\./);
    assert.match(html, /5 free Core 9-card packs in each sport after verification/);
    const owned = html.indexOf(`href="/fantasy/cards?tab=packs&amp;sport=${sport}&amp;packs=mine"`);
    assert.ok(owned > 0 && owned < html.indexOf("Claim free daily pack"));
    assert.ok(html.includes(`href="/fantasy/cards?tab=packs&amp;sport=${sport}"`));
    assert.match(html, /different eligible copy in each team/);
    assert.match(
      html,
      /In Traditional and All Star, a 50-point game earns 50 points for Core and 70 for Legendary \(1\.4\u00d7\)/,
    );
    assert.equal(
      html.includes("In Core, every card scores at 1.0\u00d7."),
      sport !== "nfl",
    );
    if (sport === "nfl") {
      assert.match(
        html,
        /1 quarterback, 2 running backs, 2 wide receivers, 1 tight end and 1 Flex/,
      );
      assert.match(html, /Round 14 team saved/);
      assert.match(html, /each empty position scores zero/);
      assert.match(html, /each player locks at their own kickoff/);
    } else {
      assert.ok(
        html.includes(
          sport === "afl"
            ? "6 backs, 8 midfielders, 6 forwards and 2 rucks"
            : "2 fullbacks or wings, 2 centres, 2 halves, 3 middle forwards and 1 Flex",
        ),
      );
      if (sport === "nrl") assert.match(html, /2 edge forwards and a hooker \(HOK\)/);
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
