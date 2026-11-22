import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { tsImport } from "tsx/esm/api";
const { approvedAustralianLineup } = await tsImport(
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
const browser = await chromium.launch({
  executablePath: process.env.DOCKED_TEST_BROWSER,
  headless: true,
});
try {
  for (const width of [390, 1440]) {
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
        team: sport === "afl" ? "Gold Coast" : "Brisbane",
        position: formation.slots[0].positions[0],
      };
      let team = drafts.get(mode) ?? {
        configuration: formation,
        cards: sport === "nfl" ? [card, card2] : [districtCard],
        revision: 0,
        selections: [],
      };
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
      .getByRole("combobox")
      .first()
      .waitFor({ timeout: 5000 })
      .catch((e) => {
        console.log("Page:", page.url());
        throw e;
      });

    await page.getByLabel("RB2", { exact: true }).selectOption(card.id);
    await page.getByRole("button", { name: "Fill empty positions" }).click();
    assert.equal(
      await page.getByLabel("RB2", { exact: true }).inputValue(),
      card.id,
    );
    assert.equal(
      await page.getByLabel("QB1", { exact: true }).inputValue(),
      card2.id,
    );
    await page
      .locator(
        '[data-slot="RB2"] .collectible-name[data-player-name="Test Runner"]',
      )
      .waitFor();
    await page.getByRole("button", { name: "Save team" }).click();
    await page.getByText("Team saved.").waitFor();
    await page.reload();
    await page.getByLabel("QB1", { exact: true }).waitFor();
    assert.equal(
      await page.getByLabel("QB1", { exact: true }).inputValue(),
      card2.id,
    );
    await page.getByLabel("Lineup format").selectOption("OPEN");
    await page.getByText("NFL All-Star draft").waitFor();
    assert.equal(
      await page.getByLabel("RB2", { exact: true }).inputValue(),
      "",
    );
    await page.getByRole("button", { name: "Fill empty positions" }).click();
    await page.getByRole("button", { name: "Save team" }).click();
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
    assert.equal(link.searchParams.get("channel"), "nfl");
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
      const picker = page.getByLabel(slot.id, { exact: true });
      await picker.selectOption(card.id);
      const face = field.locator(
        '[data-slot="' + slot.id + '"] .collectible-face',
      );
      await face.waitFor();
      assert.match(await face.innerText(), /#003 \/ 400/);
      const box = await face.boundingBox();
      assert(box.width > 44 && box.x >= 0 && box.x + box.width <= width);
      assert.equal(await field.locator(".formation-markings").count(), 1);
      await page.getByRole("button", { name: "List view" }).click();
      assert.equal(await picker.inputValue(), card.id);
      await page.getByRole("button", { name: "Field view" }).click();
      await page.getByRole("button", { name: "Save team" }).click();
      await page.getByText("Team saved.").waitFor();
      await page.reload();
      await face.waitFor();
      assert.equal(await picker.inputValue(), card.id);
      await page.getByLabel("Lineup format").selectOption("OPEN");
      await page.getByText(sport.toUpperCase() + " All-Star draft").waitFor();
      assert.equal(await picker.inputValue(), "");
      console.log(
        "PASS",
        width,
        sport,
        "field position, serial, view switch, save/reload, independent All-Star",
      );
    }
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
