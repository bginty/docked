import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium, webkit } from "playwright";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { tsImport } from "tsx/esm/api";
const { sevenIssues } = await tsImport("../src/core/nfl-seven.ts", import.meta.url);
const { approvedAustralianLineup, australian2027Lineup } = await tsImport(
  "../src/core/approved-australian-rules.ts",
  import.meta.url,
);
const layout = await readFile("src/app/layout.tsx", "utf8");
const css = (
  await Promise.all(
    Array.from(layout.matchAll(/import "\.\/([^"]+\.css)";/g), ([, file]) =>
      readFile("src/app/" + file, "utf8"),
    ),
  )
).join("\n");
const config = JSON.parse(await readFile("config/nfl-seven-v1.json", "utf8"));
const card = {
  id: "aaaaaaaa-0000-4000-8000-000000000001",
  player_id: "aaaaaaaa-0000-4000-8000-000000000002",
  name: "Test Runner",
  position: "RB",
  tier: "CORE",
  serial: 1,
  sport: "nfl",
  status: "active",
  listed: false,
};
const card2 = {
  ...card,
  id: "aaaaaaaa-0000-4000-8000-000000000003",
  player_id: "aaaaaaaa-0000-4000-8000-000000000004",
  name: "Test Quarterback",
  position: "QB",
};
const js = (
  await build({
    stdin: {
      contents: `
import {createRoot} from 'react-dom/client';
import {PersonalTeam} from './src/components/personal-team';
import {PackReviewCard} from './src/components/pack-review-card';
import {EnvironmentProvider} from './src/components/environment-context';
const card=${JSON.stringify(card)};
createRoot(document.getElementById('root')).render(<EnvironmentProvider value={{publicCustomer:true,loungeAvailable:true}}><PersonalTeam sport={new URL(location.href).searchParams.get("sport") || "nfl"}/><ul><PackReviewCard card={card} owned onView={()=>{}} /></ul></EnvironmentProvider>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  })
).outputFiles[0].contents;
const server = createServer((req, res) => {
  if (req.url === "/layout.css") {
    res.setHeader("Content-Type", "text/css");
    res.end(css);
  } else if (req.url === "/main.js") {
    res.setHeader("Content-Type", "text/javascript");
    res.end(js);
  } else {
    res.setHeader("Content-Type", "text/html");
    res.end(
      '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/layout.css"><div class="fantasy-mode" id="root"></div><script src="/main.js"></script>',
    );
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const engine = process.env.DOCKED_TEST_ENGINE === "webkit" ? webkit : chromium;
const browser = await engine.launch({
  executablePath: process.env.DOCKED_TEST_BROWSER,
  headless: true,
});
try {
  for (const width of [360, 412, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 860 } });
    page.on("pageerror", (e) => console.error(e.message));
    const drafts = new Map();
    const origin = "http://127.0.0.1:" + server.address().port;
    await page.route("**/api/personal-team?*", async (route) => {
      const request = route.request();
      const params = new URL(request.url()).searchParams;
      const sport = params.get("sport");
      const mode = sport + ":" + params.get("mode");
      const formation =
        sport === "nfl" ? config : approvedAustralianLineup(sport);
      const districtCard = {
        ...card,
        sport,
        tier: "ULTRA_RARE",
        serial: 3,
        team: sport === "afl" ? "Western Bulldogs" : "Brisbane",
        position: formation.slots[0].positions[0],
      };
      let team = drafts.get(mode) ?? {
        configuration: formation,
        cards:
          sport === "nfl"
            ? [
                card,
                card2,
                {
                  ...card2,
                  id: "aaaaaaaa-0000-4000-8000-000000000005",
                  player_id: "aaaaaaaa-0000-4000-8000-000000000006",
                  name: "Reserve Quarterback",
                },
              ]
            : [districtCard],
        revision: 0,
        selections: [],
      };
      if (
        new URL(page.url()).searchParams.has("pickerTest") &&
        !drafts.has(mode)
      ) {
        const tiers = [
          "ICON",
          "LEGENDARY",
          "ULTRA_RARE",
          "ELITE",
          "RARE",
          "CORE",
          "CORE",
          "CORE",
          "CORE",
        ];
        const names = [
          "Avery Stone",
          "Blair Vale",
          "Casey Lane",
          "Drew West",
          "Emery Cole",
          "Finley Kent",
          "Harper Frost",
          "Indy Rivers",
          "Jules Nash",
        ];
        const pool = tiers.map((tier, i) => ({
          ...card2,
          id: "copy-" + i,
          player_id: "player-" + i,
          tier,
          name: names[i],
          averageScore: [null, 0, 88.25, -2, 101, 47, 50, 33, 10][i],
          team: "BUF",
          serial: i + 1,
        }));
        team = {
          ...team,
          configuration: { ...formation, salaryCap: 1100000 },
          cards: [
            card,
            card2,
            ...pool,
            {
              ...card,
              name: "Runner Flex Copy",
              position: "QB",
              id: "alternate-copy",
            },
          ],
          selections: [
            { slot: "RB2", card: card.id },
            { slot: "QB1", card: card2.id },
          ],
        };
      }
      if (request.method() === "POST") {
        const next = request.postDataJSON();
        assert.equal(next.revision, team.revision);
        team = {
          ...team,
          revision: team.revision + 1,
          selections: next.selections,
        };
        drafts.set(mode, team);
      }
      await route.fulfill({ json: team });
    });
    await page.goto("http://127.0.0.1:" + server.address().port);
    await page
      .getByRole("button", { name: "Traditional", pressed: true })
      .waitFor({ timeout: 5000 })
      .catch((e) => {
        console.log("Page:", page.url());
        throw e;
      });

    const marker = (slot) =>
      page.locator('[data-slot="' + slot + '"] .team-marker');
    const picker = page.getByRole("dialog");
    const replace = picker.getByRole("button", { name: "Replace player" });
    const filters = picker.getByRole("button", { name: /^Filters/ });
    const back = picker.getByRole("button", { name: "Back to current player" });
    const close = picker.getByRole("button", { name: "Close panel" });
    const add = page.getByRole("button", { name: "Add to Team", exact: true });
    async function choose(name) {
      const choice = page
        .getByRole("dialog")
        .getByRole("button", { name: new RegExp("^" + name + ",") });
      await choice.click();
      assert.equal(await choice.getAttribute("aria-pressed"), "true");
      await add.click();
    }
    await marker("RB2").waitFor();
    assert.match(await page.locator("details.team-starter summary").innerText(), /Position gaps/);
    await marker("RB2").click();
    await choose(card.name);
    await page.getByRole("button", { name: "Auto Fill" }).click();
    assert.match(await marker("RB2").innerText(), /Test Runner/i);
    assert.match(await marker("QB1").innerText(), /Test Quarterback/i);
    await page.getByText("Team saved.").waitFor();
    await page.reload();
    await marker("QB1").waitFor();
    assert.match(await marker("QB1").innerText(), /Test Quarterback/i);
    await marker("QB1").click();
    await replace.click();
    await page.getByRole("dialog").getByRole("button", { name: /^Reserve Quarterback,/ }).click();
    assert.match(await marker("QB1").innerText(), /Reserve Quarterback/i);
    await page.getByRole("group", { name: "Lineup format" }).getByRole("button", { name: "All Star" }).click();
    await page
      .getByRole("button", { name: "All Star", pressed: true })
      .waitFor();
    await marker("RB2").waitFor();
    assert.match(await marker("RB2").innerText(), /Add player/);
    await page.getByRole("button", { name: "Auto Fill" }).click();
    await page.getByText("Team saved.").waitFor();
    assert.equal(drafts.size, 2);
    await page.getByRole("button", { name: "Share Test Runner" }).click();
    const link = new URL(
      await page
        .getByRole("link", { name: "Share to Locker Room" })
        .getAttribute("href"),
      "http://localhost",
    );
    assert.equal(link.pathname, "/fantasy/social");
    assert.equal(link.searchParams.get("shareCard"), card.id);
    assert.equal(link.searchParams.get("sport"), "nfl");
    assert.equal(link.searchParams.get("rooms"), "1");
    console.log(
      "PASS width " +
        width +
        " manual selection, fill empty, independent formats, persistence and social link",
    );
    for (const sport of ["afl", "nrl"]) {
      const slot = approvedAustralianLineup(sport).slots[0];
      await page.goto(origin + "/?sport=" + sport);
      const field = page.locator(
        '[data-sport="' + sport + '"].compact-sport-formation',
      );
      await field.waitFor();
      const fieldBox = await field.boundingBox();
      const toolbar = await page
        .locator(".personal-pitch .field-toolbar")
        .boundingBox();
      assert(
        toolbar.y + toolbar.height <= fieldBox.y + 1,
        "Toolbar must clear the formation",
      );
      const tile = marker(slot.id);
      await tile.click();
      await choose(card.name);
      await tile.click();
      const dialog = page.getByRole("dialog");
      if (sport === "afl") {
        const bounds = await page
          .locator(".team-detail-card")
          .first()
          .evaluate((el) => {
            const text = (selector) => {
              const element = el.querySelector(selector);
              const range = document.createRange();
              range.selectNodeContents(element);
              return range.getBoundingClientRect();
            };
            return {
              club: el.querySelector(".collectible-city").textContent,
              bottom: text(".collectible-city").bottom,
              top: text(".collectible-edition").top,
            };
          });
        assert.match(bounds.club, /Western Bulldogs/i);
        assert(bounds.bottom <= bounds.top, JSON.stringify(bounds));
      }
      assert.match(
        await dialog.locator(".team-detail-card .collectible-face").innerText(),
        /#003 \/ 400/,
      );
      await dialog.getByRole("button", { name: "Remove from team" }).click();
      assert.match(await tile.innerText(), /Add player/);
      await page.getByRole("button", { name: "Auto Fill" }).click();
      const filled = field
        .locator(".team-marker")
        .filter({ hasText: "Test Runner" });
      if (
        width === 412 &&
        sport === "afl" &&
        process.env.DOCKED_TEAM_PREVIEW_PATH
      ) {
        await page
          .locator(".team-builder")
          .screenshot({ path: process.env.DOCKED_TEAM_PREVIEW_PATH });
      }
      const box = await filled.boundingBox();
      assert(
        box.width >= 44 &&
          box.height >= 44 &&
          box.height <= 76 &&
          box.x >= 0 &&
          box.x + box.width <= width,
        JSON.stringify(box),
      );
      if (sport === "afl") {
        const mids = field.locator('[data-group="MID"] .team-marker');
        const [first, fourth, fifth] = await Promise.all(
          [0, 3, 4].map((i) => mids.nth(i).boundingBox()),
        );
        assert.equal(first.y, fourth.y);
        assert(fifth.y > first.y);
      }
      assert.equal(await field.locator(".formation-markings").count(), 1);
      await page.getByRole("button", { name: "List view" }).click();
      await page
        .locator(".team-marker")
        .filter({ hasText: "Test Runner" })
        .click();
      await dialog.getByRole("button", { name: "Close panel" }).click();
      await page.getByRole("button", { name: "Field view" }).click();
      await page.getByText("Team saved.").waitFor();
      await page.reload();
      await filled.waitFor();
      await page.getByRole("button", { name: "Clear team" }).click();
      await dialog.getByRole("button", { name: "Keep team" }).click();
      await filled.waitFor();
      await page.getByRole("button", { name: "Clear team" }).click();
      await dialog.getByRole("button", { name: "Clear draft" }).click();
      assert.equal(await filled.count(), 0);
      await page.getByText("Team saved.").waitFor();
      await page.reload();
      await field.waitFor();
      assert.equal(await filled.count(), 0);
      await page.getByRole("group", { name: "Lineup format" }).getByRole("button", { name: "All Star" }).click();
      await field.waitFor();
      assert.equal(await filled.count(), 0);
      await page.getByRole("button", { name: "Auto Fill" }).click();
      await filled.click();
      await dialog.getByText(/Current player/).waitFor();
      await dialog.getByRole("button", { name: "Close panel" }).click();
      await page.getByText("Team saved.").waitFor();
      console.log(
        "PASS",
        width,
        sport,
        "field position, serial, view switch, save/reload, independent All-Star",
      );
    }
    drafts.clear();
    await page.goto(origin + "/?pickerTest=1");
    await marker("QB1").click();
    const tileByName = (name) =>
      picker.getByRole("button", { name: new RegExp("^" + name + ",") });
    const order = picker.getByRole("combobox", { name: "Sort" });
    assert.match(
      await picker.locator(".picker-budget").innerText(),
      /Remaining cap.*\$100,000/s,
    );
    assert.equal(await picker.locator(".team-detail-card .collectible-face").count(), 1);
    assert.equal(await picker.getByRole("searchbox").count(), 0);
    await replace.click();
    assert.equal(await order.inputValue(), "average");
    assert.equal(await picker.getByRole("combobox", { name: "Rarity" }).count(), 0);
    assert.match(
      await picker.locator(".picker-budget").innerText(),
      /Available cap.*\$600,000/s,
    );
    await filters.click();
    const rarity = picker.getByRole("combobox", { name: "Rarity" });
    await rarity.selectOption("RARE");
    assert.equal(await picker.locator(".picker-card").count(), 1);
    assert.ok(await tileByName("Emery Cole").isEnabled());
    await rarity.selectOption("");
    await order.selectOption("multiplier");
    await picker.getByLabel("Show unavailable cards").check();
    assert.match(
      await tileByName("Avery Stone").innerText(),
      /Over cap by \$200,000/,
    );
    assert.equal(await tileByName("Avery Stone").isDisabled(), true);
    assert.equal(await picker.locator(".picker-card").count(), 8);
    const scoreFilter = picker.getByRole("combobox", { name: "Average score" });
    await scoreFilter.selectOption("50");
    assert.equal(await picker.locator(".picker-card").count(), 3);
    assert.equal(await order.inputValue(), "average");
    assert.match(
      await picker.locator(".picker-card").first().innerText(),
      /101/,
    );
    await scoreFilter.selectOption("known");
    assert.equal(await picker.locator(".picker-card").count(), 8);
    const tiles = picker.locator(".picker-card");
    assert.match(await tiles.first().innerText(), /Buffalo/i);
    assert.equal(await tiles.locator(".player-jersey").count(), 8);
    assert.equal(await tiles.locator(".rarity-badge").count(), 8);
    const firstRow = await Promise.all([tiles.first().boundingBox(), tiles.nth(1).boundingBox()]);
    assert.equal(firstRow[0].y, firstRow[1].y);
    assert.ok(firstRow[0].x + firstRow[0].width < firstRow[1].x);
    assert.ok(await picker.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await picker.getByRole("button", { name: "Card list" }).click();
    assert.equal(await picker.locator(".team-picker-list .picker-card").count(), 8);
    await picker.getByRole("button", { name: "Card grid" }).click();
    await scoreFilter.selectOption("any");
    await order.selectOption("name");
    assert.match(
      await picker.locator(".picker-card").first().getAttribute("aria-label"),
      /^Avery Stone,/,
    );
    await order.selectOption("salary");
    assert.match(
      await picker.locator(".picker-card").first().getAttribute("aria-label"),
      /^Finley Kent,/,
    );
    assert.match(
      await tileByName("Runner Flex Copy").innerText(),
      /In lineup.*RB2/,
    );
    assert.equal(await tileByName("Runner Flex Copy").isDisabled(), true);
    await order.selectOption("rarity");
    assert.match(
      await picker.locator(".picker-card").first().getAttribute("aria-label"),
      /^Avery Stone,/,
    );
    await picker.getByRole("button", { name: "Next page" }).click();
    assert.equal(await picker.locator(".picker-card").count(), 3);
    await picker.getByRole("button", { name: "Previous page" }).click();
    if (width === 412 && process.env.DOCKED_PICKER_PREVIEW_PATH) {
      await picker.screenshot({ path: process.env.DOCKED_PICKER_PREVIEW_PATH });
    }
    await back.click();
    await picker.getByText("Current player").waitFor();
    assert.equal(await picker.evaluate(el => el.scrollTop), 0);
    await picker.getByRole("button", { name: "Back to lineup" }).click();
    assert.equal(drafts.has("nfl:SALARY_CAP"), false);
    assert.match(await marker("QB1").innerText(), /Test Quarterback/i);
    await marker("QB1").click();
    await replace.click();
    await filters.click();
    assert.equal(await order.inputValue(), "rarity");
    assert.equal(await picker.getByLabel("Show unavailable cards").isChecked(), true);
    await picker.getByRole("searchbox").fill("Emery");
    await tileByName("Emery Cole").click();
    assert.match(await marker("QB1").innerText(), /Emery Cole/i);
    await marker("RB1").click();
    assert.equal(await picker.getByRole("searchbox").inputValue(), "Emery");
    assert.equal(await order.inputValue(), "rarity");
    assert.equal(await picker.locator(".picker-card").count(), 0);
    await filters.click();
    await scoreFilter.selectOption("50");
    await page.goto(origin + "/?sport=afl");
    await marker(approvedAustralianLineup("afl").slots[0].id).click();
    assert.equal(await picker.getByRole("searchbox").inputValue(), "");
    await filters.click();
    assert.equal(await scoreFilter.inputValue(), "any");
    await page.goto(origin + "/?pickerTest=1");
    await marker("RB1").click();
    assert.equal(await picker.getByRole("searchbox").inputValue(), "Emery");
    await filters.click();
    assert.equal(await scoreFilter.inputValue(), "50");
    assert.equal(await order.inputValue(), "average");
    await picker.getByRole("button", { name: "Reset filters" }).click();
    assert.equal(await picker.getByRole("searchbox").inputValue(), "");
    assert.equal(await order.inputValue(), "average");
    assert.equal(await tileByName("Test Runner").isDisabled(), true);
    assert.match(await tileByName("Test Runner").innerText(), /In lineup.*RB2/);
    await picker.getByRole("button", { name: "Close panel" }).click();
    await page.getByRole("group", { name: "Lineup format" }).getByRole("button", { name: "All Star" }).click();
    await marker("QB1").click();
    await picker.getByText(/No salary cap/).waitFor();
    await replace.click();
    await order.selectOption("multiplier");
    await tileByName("Avery Stone").click();

    if (await add.isVisible()) await add.click();
    assert.match(await marker("QB1").innerText(), /Avery Stone/i);
    console.log(
      "PASS",
      width,
      "owned position picker, cap and replacement, duplicate player, score filters and five sorts, pagination, explicit confirmation and uncapped All-Star",
    );
    // A 2027 position change elsewhere in the team must not disable MID8.
    // 21 x $600k + $700k + 3 x $100k upgrades = $13.6m.
    const afl = australian2027Lineup("afl");
    const lineup = afl.slots.map(({ id, positions }, i) => ({
      ...card, id, player_id: id, sport: "afl", team: "West Coast",
      name: id === "MID8" ? "Harley Reid" : "Starter " + id,
      tier: id === "MID8" || i < 3 ? "ULTRA_RARE" : "RARE",
      position: i < 2 ? "FWD" : positions[0],
    }));
    const reserve = (id, position, extra = {}) => ({
      ...lineup[0], id, player_id: id, name: id, position, ...extra,
    });
    const replacementCards = [
      reserve("Dual Player", "FWD", { eligible_positions: ["FWD", "MID"] }),
      reserve("Other team", "MID", { usedInMode: "OPEN" }),
      reserve("Duplicate", "MID", { player_id: "MID2" }),
      reserve("Locked", "MID", { kickoffLocked: true }),
      reserve("Defender A", "DEF"),
      reserve("Defender B", "DEF"),
    ];
    const fixture = {
      revision: 7, cards: [...lineup, ...replacementCards], configuration: afl,
      selections: lineup.map(({ id }) => ({ slot: id, card: id })),
    };
    drafts.set("afl:SALARY_CAP", fixture);
    await page.goto(origin + "/?sport=afl");
    await marker("MID8").click();
    await replace.click();
    await picker.getByText("$900,000", {exact:true}).waitFor({ timeout: 3000 });
    assert.equal(await picker.locator(".picker-card:enabled").count(), 1);
    await tileByName("Dual Player").click();
    assert.match(await marker("MID8").innerText(), /Dual Player/i);
    assert.equal(drafts.get("afl:SALARY_CAP").revision, 7);
    await page.getByRole("button", {name: "Review BACK1", exact: true}).click();
    await replace.click();
    await tileByName("Defender A").click();
    assert.equal(drafts.get("afl:SALARY_CAP").revision, 7);
    await page.getByRole("button", {name: "Review BACK2", exact: true}).click();
    await replace.click();
    await tileByName("Defender B").click();
    await page.getByText("Team saved.").waitFor({ timeout: 3000 });
    const saved = drafts.get("afl:SALARY_CAP");
    assert.equal(saved.revision, 8);
    assert.equal(saved.selections.length, 22);
    assert.deepEqual(sevenIssues("SALARY_CAP", saved.selections, saved.cards, true, afl).errors, []);
    await page.reload();
    await marker("MID8").waitFor();
    assert.match(await marker("MID8").innerText(), /Dual Player/i);
    await marker("RUCK1").click();
    await replace.click();
    await picker.getByText(/No eligible replacements/).waitFor({ timeout: 3000 });
    assert.equal(await tileByName("Starter RUCK2").isDisabled(), true);
    await back.click();
    await close.click();
    await marker("MID1").click();
    await replace.click();
    await filters.click();
    await picker.getByLabel("Show unavailable cards").check();
    assert.equal(await tileByName("Duplicate").isDisabled(), true);
    assert.equal(await tileByName("Other team").isDisabled(), true);
    assert.equal(await tileByName("Locked").isDisabled(), true);
    console.log("PASS", width, "MID8 replacement, two position changes, one valid autosave");
    // Compare occupied and vacant slots with the same Australian inventory.
    // A direct replacement should save once, even with the cap fully spent.
    for (const sport of ["afl", "nrl"]) {
      const cfg = australian2027Lineup(sport);
      const target = sport === "afl" ? "MID8" : "HOK1";
      const primary = sport === "afl" ? "MID" : "HOK";
      const starters = cfg.slots.map(({ id, positions }, i) => ({
        ...card, sport, id, player_id: id, position: positions[0],
        name: "Starter " + id, team: sport === "afl" ? "Adelaide" : "Brisbane",
        tier: i < (sport === "afl" ? 6 : 4) ? "ULTRA_RARE" : "RARE",
      }));
      const selected = starters.find(c => c.id === target);
      const option = (id, extra = {}) => ({
        ...selected, id, player_id: id, name: id, ...extra,
      });
      const secondary = sport === "afl" ? "FWD" : "MID";
      const alternate = option("Dual Reserve", {
        position: secondary, eligible_positions: [secondary, primary], averageScore: 64,
      });
      const occupied = starters.find(c => c.id !== target && c.position === primary)
        ?? starters.find(c => c.id === "FLEX1");
      const options = [
        ...starters, alternate,
        option("Already picked", { player_id: occupied.player_id }),
        option("Reserved copy", { usedInMode: "OPEN" }),
        option("Too expensive", { tier: "LEGENDARY" }),
      ];
      const picks = starters.map(({ id }) => ({ slot: id, card: id }));
      const key = sport + ":SALARY_CAP";
      const fixture = { configuration: cfg, cards: options, revision: 9, selections: picks };
      assert.equal(sevenIssues("SALARY_CAP", picks, options, true, cfg).remaining, 0);
      drafts.set(key, { ...fixture, selections: picks.filter(p => p.slot !== target) });
      await page.goto(origin + "/?sport=" + sport);
      await marker(target).waitFor();
      assert.equal(await page.locator("details.team-starter").count(), 0);
      assert.ok(await page.getByRole("button", { name: "Auto Fill", exact: true }).isVisible());
      await marker(target).click();
      if (await picker.getByRole("button", { name: "Reset filters" }).isVisible())
        await picker.getByRole("button", { name: "Reset filters" }).click();
      const enabledNames = () => picker.locator(".picker-card:enabled")
        .evaluateAll(nodes => nodes.map(n => n.getAttribute("aria-label")));
      const vacant = await enabledNames();
      drafts.set(key, fixture);
      await page.reload();
      await marker(target).click();
      await replace.click();
      assert.deepEqual(await enabledNames(), vacant.filter(n => !n.startsWith(selected.name + ",")));
      await filters.click();
      await picker.getByLabel("Show unavailable cards").check();
      assert.equal(await picker.locator(".picker-card").first().isEnabled(), true);
      await scoreFilter.selectOption("75");
      await picker.getByRole("button", { name: "Show all eligible replacements" }).click();
      assert.equal(await order.inputValue(), "average");
      assert.equal(await tileByName("Dual Reserve").isEnabled(), true);
      await tileByName("Dual Reserve").click();
      await page.getByText("Team saved.").waitFor({ timeout: 3000 });
      const updated = drafts.get(key);
      assert.equal(updated.revision, 10);
      assert.deepEqual(updated.selections, [...picks.filter(p => p.slot !== target), { slot: target, card: alternate.id }]);
      assert.deepEqual(sevenIssues("SALARY_CAP", updated.selections, options, true, cfg).errors, []);
      await page.reload();
      await marker(target).waitFor();
      assert.match(await marker(target).innerText(), /Dual Reserve/i);
      await marker(target).click();
      await replace.click();
      await filters.click();
      await picker.getByLabel("Show unavailable cards").uncheck();
      await back.click();
      await close.click();

      // A collection with no spare must explain the blockers automatically.
      drafts.set(key, { ...fixture, cards: options.filter(c => c !== alternate) });
      await page.reload();
      await marker(target).click();
      await replace.click();
      assert.equal(await picker.locator(".picker-card:enabled").count(), 0);
      assert.doesNotMatch(await picker.innerText(), /My cards \(0\)/);
      assert.match(await picker.innerText(), /In lineup/);
      await picker.getByRole("searchbox").fill("Too expensive");
      assert.equal(await tileByName("Too expensive").isDisabled(), true);
      assert.match(await tileByName("Too expensive").innerText(), /Over cap by \$200,000/);
      await picker.getByRole("searchbox").fill("Reserved copy");
      assert.match(await picker.innerText(), /In All-Star/);
      assert.equal(await tileByName("Reserved copy").isDisabled(), true);
      assert.equal(drafts.get(key).revision, 9);
      console.log("PASS", width, sport, "direct DPP replacement at cap, reload, unavailable reasons");
    }
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
