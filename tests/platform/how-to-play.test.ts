import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { customerSportNames, customerSports } from "../../src/core/customer-sports";
import { HowToPlay } from "../../src/components/how-to-play";

for (const sport of customerSports) {
  test(`${customerSportNames[sport]} guide uses its own packs, lineup, scoring example and links`, () => {
    const html = renderToStaticMarkup(createElement(HowToPlay, { sport }));
    assert.ok(html.includes(`<p>${customerSportNames[sport]}</p>`));
    assert.ok(html.includes(`standard-${sport}-9-240.webp`));
    assert.ok(html.includes(`premium-${sport}-9-240.webp`));
    assert.equal([...html.matchAll(/<li>/g)].length, 3);
    const position = { afl: "FWD", nfl: "QB", nrl: "HOK" }[sport];
    assert.ok(html.includes(`<b>${position}</b>`));
    assert.match(html, /10 base points times the Elite multiplier of 1\.2 gives 12 points/);
    for (const route of ["play", "scoring/how-it-works"]) {
      assert.ok(html.includes(`href="/fantasy/${route}?sport=${sport}"`));
    }
  });
}
