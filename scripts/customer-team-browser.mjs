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
        team: sport === "afl" ? "Gold Coast" : "Brisbane",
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

    const marker = (slot) =>
      page.locator('[data-slot="' + slot + '"] .team-marker');
    await marker("RB2").click();
    await page.getByLabel("Add player", { exact: true }).selectOption(card.id);
    await page.getByRole("button", { name: "Auto Fill" }).click();
    assert.match(await marker("RB2").innerText(), /Test Runner/i);
    assert.match(await marker("QB1").innerText(), /Test Quarterback/i);
    await page.getByRole("button", { name: "Save team" }).click();
    await page.getByText("Team saved.").waitFor();
    await page.reload();
    await marker("QB1").waitFor();
    assert.match(await marker("QB1").innerText(), /Test Quarterback/i);
    await marker("QB1").click();
    await page
      .getByLabel("Replace player", { exact: true })
      .selectOption({ label: "Reserve Quarterback - Core" });
    assert.match(await marker("QB1").innerText(), /Reserve Quarterback/i);
    await page.getByLabel("Lineup format").selectOption("OPEN");
    await page
      .getByRole("option", { name: "NFL All-Star Draft" })
      .waitFor({ state: "attached" });
    await marker("RB2").waitFor();
    assert.match(await marker("RB2").innerText(), /Add player/);
    await page.getByRole("button", { name: "Auto Fill" }).click();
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
      const tile = marker(slot.id);
      await tile.click();
      await page
        .getByLabel("Add player", { exact: true })
        .selectOption(card.id);
      await tile.click();
      const dialog = page.getByRole("dialog");
      assert.match(
        await dialog.locator(".collectible-face").innerText(),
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
      await page.getByRole("button", { name: "Save team" }).click();
      await page.getByText("Team saved.").waitFor();
      await page.reload();
      await filled.waitFor();
      await page.getByRole("button", { name: "Clear team" }).click();
      await dialog.getByRole("button", { name: "Keep team" }).click();
      await filled.waitFor();
      await page.getByRole("button", { name: "Clear team" }).click();
      await dialog.getByRole("button", { name: "Clear draft" }).click();
      assert.equal(await filled.count(), 0);
      await page.getByRole("button", { name: "Reload saved team" }).click();
      await filled.waitFor();
      await page.getByLabel("Lineup format").selectOption("OPEN");
      await field.waitFor();
      assert.equal(await filled.count(), 0);
      await page.getByRole("button", { name: "Auto Fill" }).click();
      await filled.click();
      await dialog.locator(".collectible-face").waitFor();
      await dialog.getByRole("button", { name: "Close panel" }).click();
      await page.getByRole("button", { name: "Save team" }).click();
      await page.getByText("Team saved.").waitFor();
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
