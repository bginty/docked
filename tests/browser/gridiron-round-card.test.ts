import { expect, test } from "@playwright/test";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import config from "../../config/nfl-seven-v1.json";
import { readFileSync } from "node:fs";

let script: string;
test.beforeAll(async () => { script = await bundleCommunityFixture("tests/fixtures/gridiron-round-card.tsx"); });
const css = [...readFileSync("src/app/layout.tsx", "utf8").matchAll(/import "\.\/([^"\n]+\.css)"/g)]
  .map(match => readFileSync("src/app/" + match[1], "utf8")).concat(readFileSync("src/components/gridiron-round-room.css","utf8")).join("\n");
for (const width of [360,1280]) test("Inspect a frozen player and replace an owned copy for the next round at " + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 820 });
  const cards = config.slots.map((slot, i) => ({
    id: "c" + i, player_id: "p" + i, name: i === 0 ? "Sample Quarterback" : "Player " + i,
    tier: "CORE", team: "BUF", position: slot.positions[0], serial: 1, sport: "nfl", listed: false, status: "active",
  }));
  cards.push({ ...cards[0], id:"reserve", player_id:"reserve", name:"Reserve QB" }, { ...cards[0], id:"listed", player_id:"listed", name:"Listed QB", listed: true });
  let picks = config.slots.map((slot,i) => ({ slot:slot.id, card:cards[i].id }));
  let saves = 0;
  let interruptResponse = false;
  let nextConflict = false;
  const player = { slot:"QB1", name:"Sample Quarterback", position:"QB", team:"BUF", tier:"RARE", tenths:11, points:440, averageScore:18.2 };
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://fixture.invalid") return route.abort();
    if (url.pathname === "/script.js") return route.fulfill({ contentType:"application/javascript",body:script });
    if (url.pathname === "/style.css") return route.fulfill({ contentType:"text/css",body:css });
    if (url.pathname === "/api/gridiron-rounds") {
      if (url.searchParams.has("slot")) return route.fulfill({ json:{ base:400,points:440,parts:[{ statistic:"passing_yards",quantity:100,centipoints:400 }],serial:13 } });
      return route.fulfill({ json:{ week:Number(url.searchParams.get("week") || 13),serverTime:"2026-12-08T00:00:00Z",
        weeks:[{week:13,opens:"2026-12-01",locks:"2026-12-03",final:false},{week:14,opens:"2026-12-06",locks:"2026-12-11",final:false}],players:[player] } });
    }
    if (url.pathname === "/api/personal-team") {
      expect(url.searchParams.get("week")).toBe("14");
      if (route.request().method() === "POST") {
        if (nextConflict) { nextConflict = false; return route.fulfill({status:409}); }
        expect(route.request().postDataJSON().revision).toBe(1+saves);
        saves++;
        picks=route.request().postDataJSON().selections;
        if (interruptResponse) { interruptResponse = false; return route.abort(); }
      }
      return route.fulfill({ json:{ cards,configuration:config,revision:1+saves,selections:picks } });
    }
    if (url.pathname === "/") return route.fulfill({contentType:"text/html",body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><body class="fantasy-mode"><div id="root"></div><script src="/script.js"></script>'});
    return route.fulfill({ status:404 });
  });
  await page.goto("https://fixture.invalid/");
  const mode = width === 360 ? "OPEN" : "SALARY_CAP";
  if (mode === "OPEN") await page.getByRole("button", { name: "All Star" }).click();
  await page.getByRole("button",{ name:"View Sample Quarterback card and round stats" }).click();
  const sheet = page.getByRole("dialog", {name:player.name});
  await sheet.getByRole("button",{name:"Flip to Round 13 stats",exact:true}).click();
  await expect(sheet.getByRole("row",{name:/passing yards 100 4/i})).toBeVisible();
  await expect(sheet.getByText("4.4 pts",{exact:true}).last()).toBeVisible();
  await expect(sheet.getByText(/18\.2/)).toBeVisible();
  await sheet.getByRole("button",{name:"Change QB1 for Round 14"}).click();
  const picker = page.getByRole("dialog");
  await expect(picker.getByRole("button",{name:/Listed QB/})).toHaveCount(0);
  await picker.getByRole("searchbox").fill("reserve");
  await picker.getByRole("button",{name:/Reserve QB,/}).click();
  await expect(page.getByText("Round 14 team saved.")).toBeVisible();
  expect(saves).toBe(1); expect(picks.find(p=>p.slot==="QB1")?.card).toBe("reserve");
  await page.getByRole("button", { name: /^QB1: Reserve QB/ }).click();
  await picker.getByText("Reserve QB · Current player").click();
  interruptResponse = true;
  await picker.getByRole("button", { name: "Remove from team" }).click();
  await expect(page.getByText(/Save unconfirmed/)).toBeVisible();
  await page.getByRole("button", { name: "Retry change" }).click();
  await expect(page.getByText("Round 14 team saved.")).toBeVisible();
  expect(saves).toBe(2);
  await expect(page.getByText("6 / 7 positions filled")).toBeVisible();
  await expect(page.getByText(/Empty positions score zero/)).toBeVisible();
  expect(picks.some(pick => pick.slot === "QB1")).toBe(false);
  nextConflict = true;
  await page.getByRole("button", { name: "Auto Fill" }).click();
  await expect(page.getByText(/changed on another device/)).toBeVisible();
  expect(saves).toBe(2);
  await page.getByRole("button", { name: "Reload saved team" }).click();
  await expect(page.getByRole("button", { name: "QB1: Add player" })).toBeVisible();
  await expect(page.getByText("6 / 7 positions filled")).toBeVisible();
  await expect(page.getByRole("button", {name: /^Save (team|Round)/i})).toHaveCount(0);
  await page.getByRole("button",{name:"Previous round"}).click();
  await expect(page.getByRole("button",{name:"View Sample Quarterback card and round stats"})).toBeVisible();
});

test("opening a new round keeps a carried team separate until the member uses it", async ({page}) => {
  const card = {id:"qb", player_id:"p", name:"Previous QB", tier:"CORE", position:"QB", status:"active", sport:"nfl", serial:1};
  const prior = [{slot:"QB1",card:card.id}];
  let writes = 0;
  await page.route("https://fixture.invalid/**", route => {
    const req = route.request();
    const {pathname} = new URL(req.url());
    if (pathname === "/script.js") return route.fulfill({contentType:"application/javascript",body:script});
    if (pathname === "/api/gridiron-rounds") return route.fulfill({json:{week:14,serverTime:"2026-12-08",weeks:[{week:14,opens:"2026-12-06",locks:"2026-12-11",final:false}]}});
    if (pathname === "/api/personal-team") {
      if (req.method() === "POST") {
        expect(req.postDataJSON().selections).toEqual(prior);
        writes++;
      }
      return route.fulfill({json:{cards:[card],configuration:config,revision:5+writes,selections:writes ? prior : [],previousSelections:writes ? undefined : prior}});
    }
    return route.fulfill({contentType:"text/html",body:'<div id="root"></div><script src="/script.js"></script>'});
  });
  await page.goto("https://fixture.invalid/");
  await expect(page.getByText("0 / 7 positions filled")).toBeVisible();
  expect(writes).toBe(0);
  await page.getByRole("button",{name:"Use previous lineup"}).click();
  await expect(page.getByText("Round 14 team saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("1 / 7 positions filled")).toBeVisible();
  expect(writes).toBe(1);
});

test("an entered team can fill an empty position after kickoff using an unstarted player", async ({page}) => {
  const now = "2026-12-12T00:00:00Z";
  const first = "2026-12-11T01:15:00Z";
  const last = "2026-12-15T01:15:00Z";
  const cards = [
    { id:"starter", player_id:"one", name:"Locked QB", position:"QB", lockAt:first },
    { id:"played", player_id:"two", name:"Early receiver", position:"WR", lockAt:first },
    { id:"later", player_id:"three", name:"Later receiver", position:"WR", lockAt:last },
  ].map(card => ({ ...card, tier:"CORE", team:"BUF", sport:"nfl", serial:1, listed:false, status:"active" }));
  let selections = [{slot:"QB1",card:"starter"}];
  let writes = 0;
  await page.route("https://fixture.invalid/**", route => {
    const req = route.request();
    const {pathname} = new URL(req.url());
    if (pathname === "/script.js") return route.fulfill({contentType:"application/javascript",body:script});
    if (pathname === "/api/gridiron-rounds") return route.fulfill({json:{
      week:14,serverTime:now,canEdit:true,nextPlayerLock:last,
      weeks:[{week:14,opens:"2026-12-06",locks:first,rollingUntil:last,final:false}],
      players:[{slot:"QB1",name:"Locked QB",position:"QB",team:"BUF",tier:"CORE",tenths:10,points:null}]
    }});
    if (pathname === "/api/personal-team") {
      if (req.method() === "POST") { writes++; selections = req.postDataJSON().selections; }
      return route.fulfill({json:{revision:writes,serverTime:now,rolling:true,cards,configuration:config,selections}});
    }
    return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script src="/script.js"></script>'});
  });
  await page.setViewportSize({width:360,height:800});
  await page.goto("https://fixture.invalid/");
  await page.getByRole("button",{name:"Edit unstarted players"}).click();
  await expect(page.getByRole("button",{name:/^QB1: Locked QB/})).toBeDisabled();
  await page.getByRole("button",{name:"WR1: Add player"}).click();
  const picker = page.getByRole("dialog");
  const early = picker.getByRole("button",{name:/Early receiver,/});
  if (await early.count()) await expect(early).toBeDisabled();
  await picker.getByRole("button",{name:/Later receiver,/}).click();
  await picker.getByRole("button",{name:"Add to Team"}).click();
  await expect(page.getByText("Round 14 team saved.")).toBeVisible();
  expect(writes).toBe(1);
  expect(selections).toEqual([{slot:"QB1",card:"starter"},{slot:"WR1",card:"later"}]);
});
