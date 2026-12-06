import { build } from "esbuild";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";

export async function capture(before, after) {
  const layout = await readFile("src/app/layout.tsx", "utf8");
  const css = (
    await Promise.all(
      Array.from(layout.matchAll(/import "\.\/([^"]+\.css)";/g), ([, file]) =>
        readFile("src/app/" + file, "utf8"),
      ),
    )
  ).join("\n");
  const toCards = (rows) =>
    rows
      .map((r) => ({
        ...r.snapshot,
        id: r.id,
        player_id: r.player_id,
        sport: r.sport,
        tier: r.rarity,
        serial: r.serial,
        max_supply: r.lifetime_cap,
        shirt: 0,
        status: "active",
        listed: false,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  const js = (
    await build({
      stdin: {
        contents: `
    import {createRoot} from "react-dom/client";
    import {CollectibleFace} from "./src/components/collectible-face";
    import {PersonalTeam} from "./src/components/personal-team";
    const {cards,team}=window.fixture;
    createRoot(document.getElementById("root")).render(team?<PersonalTeam sport="afl"/>:<main className="page-shell">
      <h1>My Cards</h1><div className="owned-grid">{cards.map(c=><div key={c.id}><CollectibleFace variant="standard" card={c}/></div>)}</div>
    </main>);
  `,
        resolveDir: process.cwd(),
        loader: "tsx",
      },
      bundle: true,
      write: false,
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
    })
  ).outputFiles[0].contents;
  const browser = await chromium.launch(
    process.env.DOCKED_TEST_BROWSER
      ? { executablePath: process.env.DOCKED_TEST_BROWSER }
      : { channel: "msedge" },
  );
  try {
    for (const [stage, rows] of [
      ["before", before],
      ["after", after],
    ]) {
      const cards = toCards(rows);
      const page = await browser.newPage({
        viewport: { width: 360, height: 760 },
        reducedMotion: "reduce",
      });
      page.setDefaultTimeout(8000);
      const faults = [];
      page.on("pageerror", (e) => {
        faults.push(e.message);
        console.error(e.message);
      });
      await page.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        if (u.origin !== "http://127.0.0.1:31741") return route.abort();
        if (u.pathname === "/layout.css")
          return route.fulfill({ contentType: "text/css", body: css });
        if (u.pathname === "/main.js")
          return route.fulfill({
            contentType: "text/javascript",
            body: Buffer.from(js),
          });
        if (u.pathname.startsWith("/brand/")) {
          const root = resolve("public");
          const path = resolve(root, "." + u.pathname);
          assert(path.startsWith(root + sep));
          return route.fulfill({ path });
        }
        if (u.pathname === "/api/personal-team")
          return route.fulfill({
            json: {
              configuration: {
                slots: [
                  { id: "MID1", positions: ["MID"] },
                  { id: "RUCK1", positions: ["RUC"] },
                ],
                sport: "afl",
                salaryCap: 1500000,
                salaries: { RARE: 100000 },
              },
              cards,
              revision: 1,
              selections: [
                {
                  card: cards.find((c) => c.name === "Luke Jackson").id,
                  slot: "MID1",
                },
              ],
            },
          });
        return route.fulfill({
          contentType: "text/html",
          body:
            '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/layout.css"><body class="fantasy-mode"><div id="root"></div><script>window.fixture=' +
            JSON.stringify({ cards, team: u.pathname === "/team" }) +
            '</script><script src="/main.js"></script>',
        });
      });
      await page.goto("http://127.0.0.1:31741/");
      await page.locator(".collectible-face").first().waitFor();
      assert.deepEqual(
        await page.locator(".collectible-position").allTextContents(),
        stage === "before" ? ["DEF", "MID"] : ["MID", "RUC"],
      );
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      await page
        .locator("main")
        .screenshot({
          path: "docs/customer-app/afl-positions/" + stage + "-cards-360.png",
        });
      if (stage === "after") {
        await page.goto("http://127.0.0.1:31741/team");
        await page
          .getByRole("button", {
            name: /MID1.*Luke Jackson.*Review changed position/,
          })
          .click();
        await page
          .getByRole("dialog")
          .getByRole("button", { name: /Ed Richards,/ })
          .click();
        await page
          .getByRole("button", { name: "Add to Team", exact: true })
          .click();
        await page.getByRole("button", { name: /RUCK1.*Add player/ }).click();
        await page
          .getByRole("dialog")
          .getByRole("button", { name: /Luke Jackson,/ })
          .waitFor();
        assert.equal(
          await page.getByRole("button", { name: /Ed Richards,/ }).count(),
          0,
        );
      }
      assert.deepEqual(faults, []);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
