import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

test("mobile swap picker defaults to the listing sport, supports cross-sport selection, and remembers appearance", async ({page}) => {
  await page.setViewportSize({width:360,height:800});
  const script = await bundleCommunityFixture("tests/fixtures/member-market-preferences.tsx");
  const css = await readFile("src/app/customer-appearance.css","utf8");
  const requests:string[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    if (url.pathname === "/ui.js" || url.pathname === "/ui.css") {
      const js = url.pathname === "/ui.js";
      response.writeHead(200, { "Content-Type": js ? "application/javascript" : "text/css" });
      response.end(js ? script : css);
      return;
    }
    if (url.pathname === "/api/marketplace") {
      const sport = url.searchParams.get("swapSport") ?? "all";
      const q = url.searchParams;
      if(q.get("view") !== "swap-cards") { response.writeHead(400); response.end(); return; }
      requests.push(sport);
      const cards = (sport === "all" ? ["afl","nfl","nrl"] : [sport]).map(s=>({
        id:s,name:"Player " + s,team:"Test club",sport:s,rarity:"CORE",serial:1,position:"FWD",
      }));
      response.writeHead(200, { "Content-Type": "application/json" });
      const matches = cards.filter(c => (!q.get("swapPosition") || c.position === q.get("swapPosition"))
        && (!q.get("swapRarity") || c.rarity === q.get("swapRarity"))
        && c.name.includes(q.get("swapSearch") ?? ""));
      response.end(JSON.stringify({state:{member:"fixture",offersEnabled:true,swapCards:matches,swapPositions:["MID","FWD"],moreSwapCards:false}}));
      return;
    }
    const light = /(?:^|;\s*)docked_appearance=light(?:;|$)/.test(request.headers.cookie ?? "");
    response.writeHead(200, { "Content-Type": "text/html", "Cache-Control": "no-store" });
    response.end(`<!doctype html><html data-appearance="${light ? "light" : "dark"}"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/ui.css"><div id="root"></div><script src="/ui.js"></script></html>`);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    await expect(page.getByRole("button",{name:"Dark",exact:true})).toHaveAttribute("aria-pressed","true");
    expect(requests).toHaveLength(0);
    await page.getByRole("button",{name:"Choose a card to offer"}).click();
    await expect(page.getByRole("combobox",{name:"Sport",exact:true})).toHaveValue("afl");
    await page.getByRole("button",{name:/Player afl,/}).click();
    await page.getByRole("combobox",{name:"Sport",exact:true}).selectOption("nrl");
    await expect(page.getByRole("button",{name:"Send swap offer"})).toBeDisabled();
    await page.getByRole("button",{name:/Player nrl,/}).click();
    const quote = page.locator(".dd-swap-summary");
    await expect(quote).toContainText("Listed player · Rare #7");
    await expect(quote).toContainText(/Player nrl · Core #1/i);
    await expect(quote).toContainText("No swap fee.");
    await expect(quote).toContainText("Expires in 48 hours.");
    await page.getByRole("button",{name:"Send swap offer"}).click();
    await expect(page.locator("#sent")).toContainText('"offered":"nrl"');
    await expect(page.locator("#sent")).toContainText('"requested":"target"');
    await page.getByRole("combobox",{name:"Sport",exact:true}).selectOption("all");
    await expect(page.locator(".swap-card-option")).toHaveCount(3);
    expect(requests).toEqual(["afl","nrl","all"]);
    const search = page.getByRole("searchbox", {name: "Search your cards"});
    const rarity = page.getByRole("combobox", {name: "Rarity"});
    const position = page.getByRole("combobox", {name: "Position"});
    const send = page.getByRole("button", {name:"Send swap offer"});
    await page.getByRole("button",{name:/Player nfl,/}).click();
    await search.fill("Player nrl");
    await expect(send).toBeDisabled();
    await expect(page.locator(".swap-card-option")).toHaveCount(1);
    await rarity.selectOption("RARE");
    await expect(page.getByText("No available cards match these filters.")).toBeVisible();
    await rarity.selectOption("CORE");
    await position.selectOption("MID");
    await expect(page.getByText("No available cards match these filters.")).toBeVisible();
    await position.selectOption("FWD");
    await page.getByRole("button",{name:/Player nrl,/}).click();
    await expect(send).toBeEnabled();
    await page.getByRole("button", {name:"Clear filters"}).click();
    await expect(send).toBeDisabled();
    await expect(search).toHaveValue("");
    await expect(position).toHaveValue("");
    await expect(rarity).toHaveValue("");
    await expect(page.getByRole("combobox",{name:"Sport",exact:true})).toHaveValue("afl");
    await expect(page.locator('[aria-label="Rugby jersey"] svg clipPath path').first()).toHaveAttribute("d",/^M57 16L29 27L5 61/);
    await expect(page.locator('[aria-label="Aussie Rules guernsey"] svg[data-uniform="guernsey"]')).toHaveAttribute("data-afl-template","GWS");
    await page.getByRole("button",{name:"Light",exact:true}).click();
    await expect(page.locator("html")).toHaveAttribute("data-appearance","light");
    await expect(page.locator(".app-content")).toHaveCSS("background-color","rgb(237, 243, 249)");
    await page.reload();
    await expect(page.getByRole("button",{name:"Light",exact:true})).toHaveAttribute("aria-pressed","true");
    await page.getByRole("button",{name:"Dark",exact:true}).click();
    await expect(page.locator("html")).toHaveAttribute("data-appearance","dark");
    await page.goto(new URL("/?counter", page.url()).href);
    await page.getByRole("button",{name:"Make counteroffer"}).click();
    await search.fill("Player afl");
    await page.getByRole("button",{name:/Player afl,/}).click();
    await page.getByRole("button",{name:"Send counteroffer"}).click();
    await expect(page.locator("#sent")).toContainText('"parent":"offer-1"');
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
