import { expect, test } from "@playwright/test";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import config from "../../config/nfl-seven-v1.json";
import { readFileSync } from "node:fs";

let script: string;
test.beforeAll(async () => { script = await bundleCommunityFixture("tests/fixtures/gridiron-round-card.tsx"); });
const css = [...readFileSync("src/app/layout.tsx", "utf8").matchAll(/import "\.\/([^"\n]+\.css)"/g)]
  .map(match => readFileSync("src/app/" + match[1], "utf8")).concat(readFileSync("src/components/lineup-guide.css","utf8"),readFileSync("src/components/gridiron-round-room.css","utf8")).join("\n");
for (const width of [360,1280]) test("Inspect a frozen player and replace an owned copy for the next round at " + width, async ({ page }) => {
  await page.setViewportSize({ width, height: 820 });
  const cards = config.slots.map((slot, i) => ({
    id: "c" + i, player_id: "p" + i, name: i === 0 ? "Sample Quarterback" : "Player " + i,
    tier: "CORE", team: "BUF", position: slot.positions[0], serial: 1, sport: "nfl", listed: false, status: "active",
  }));
  cards.push({ ...cards[0], id:"reserve", player_id:"reserve", name:"Reserve QB" }, { ...cards[0], id:"listed", player_id:"listed", name:"Listed QB", listed: true });
  let picks = config.slots.map((slot,i) => ({ slot:slot.id, card:cards[i].id }));
  let saves = 0;
  let acceptReplacement!: () => void;
  const accepted = new Promise<void>(resolve => { acceptReplacement = resolve; });
  let interruptResponse = false;
  let nextConflict = false;
  const player = { slot:"QB1", name:"Sample Quarterback", position:"QB", team:"BUF", tier:"RARE", tenths:11, points:440, averageScore:18.2 };
  await page.route("**/*", async route => {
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
        if (saves === 1) await accepted;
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
  await expect(picker.getByText("Current player")).toBeVisible();
  await expect(picker.getByRole("button", { name: "Cancel" })).toBeVisible();
  if (mode === "SALARY_CAP") await expect(picker.getByText(/After release/)).toBeVisible();
  await picker.getByRole("button", { name: "Replace player" }).click();
  expect(saves).toBe(0);
  await expect(picker.getByRole("button",{name:/Listed QB/})).toHaveCount(0);
  await picker.getByRole("searchbox").fill("reserve");
  await picker.getByRole("button",{name:/Reserve QB,.*Replace now/}).click();
  try {
    await expect(page.getByText("Saving…")).toBeVisible();
    await expect(page.getByRole("button", { name: /^QB1: Sample Quarterback/ })).toBeVisible();
  } finally {
    acceptReplacement();
  }
  await expect(page.getByText("Round 14 team saved.")).toBeVisible();
  expect(saves).toBe(1); expect(picks.find(p=>p.slot==="QB1")?.card).toBe("reserve");
  await page.getByRole("button", { name: /^QB1: Reserve QB/ }).click();
  await expect(picker.locator(".team-detail-card")).toBeVisible();
  interruptResponse = true;
  await picker.getByRole("button", { name: "Remove from team" }).click();
  await expect(page.getByText(/couldn’t confirm the change/)).toBeVisible();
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

test("a first entry may use a private team that has never entered this round", async ({page}) => {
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
  await expect(page.getByText(/Position gaps/i)).toHaveCount(0);
  await expect(page.getByRole("button", {name:"Auto Fill", exact:true})).toBeVisible();
  expect(writes).toBe(0);
  await page.getByRole("button",{name:"Use previous lineup"}).click();
  await expect(page.getByText("Round 14 team saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("1 / 7 positions filled")).toBeVisible();
  expect(writes).toBe(1);
});

test("a carried team is editable immediately and loading it makes no save request", async ({ page }) => {
  const card = { id: "qb", player_id: "p", name: "Carried QB", tier: "CORE", position: "QB", status: "active", sport: "nfl", serial: 1 };
  let writes = 0;
  await page.route("https://fixture.invalid/**", route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname === "/script.js") return route.fulfill({contentType:"application/javascript",body:script});
    if (url.pathname === "/api/gridiron-rounds") return route.fulfill({json:{
      week: Number(url.searchParams.get("week") ?? 16), serverTime:"2026-12-19",
      weeks:[16,17,18].map(week=>({week,opens:week===16?"2026-12-18":"2026-12-25",locks:week===16?"2026-12-25":"2027-01-01",final:false})),
      players:[{slot:"QB1",name:card.name,position:"QB",team:"BUF",tier:"CORE",tenths:10,points:null}]
    }});
    if (url.pathname === "/api/personal-team") {
      if (req.method() === "POST") writes++;
      return route.fulfill({json:{cards:[card],configuration:config,revision:0,selections:[{slot:"QB1",card:card.id}]}});
    }
    return route.fulfill({contentType:"text/html",body:'<div id="root"></div><script src="/script.js"></script>'});
  });
  await page.goto("https://fixture.invalid/");
  await expect(page.getByText("1 / 7 positions filled")).toBeVisible();
  await expect(page.getByRole("button",{name:"Use previous lineup"})).toHaveCount(0);
  await page.getByLabel("Select round").selectOption("18");
  await expect(page.getByText(/1 \/ 7 positions filled.*Team selection opens/)).toBeVisible();
  expect(writes).toBe(0);
});


test("Rounds 16–18 show the carried players on mobile before editing opens", async ({ page }) => {
  await page.setViewportSize({ width:360, height:800 });
  const weeks = [16,17,18].map(week => ({week,opens:"2026-12-20T00:00:00Z",locks:"2026-12-29T00:00:00Z",final:false}));
  const player = {slot:"QB1",name:"Carried QB",position:"QB",team:"BUF",tier:"CORE",tenths:10,points:null};
  await page.route("https://fixture.invalid/**", route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/script.js") return route.fulfill({contentType:"application/javascript",body:script});
    if (url.pathname === "/api/gridiron-rounds") return route.fulfill({json:{weeks,week:Number(url.searchParams.get("week") || 16),
      serverTime:"2026-12-11T00:00:00Z",players:[player],roundRows:[],seasonRows:[]}});
    if (url.pathname === "/") return route.fulfill({contentType:"text/html",body:'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script src="/script.js"></script>'});
    return route.fulfill({status:404});
  });
  await page.goto("https://fixture.invalid/");
  for (const week of [16,17,18]) {
    await page.getByLabel("Select round").selectOption(String(week));
    await expect(page.getByLabel("Upcoming lineup for Round "+week)).toBeVisible();
    await expect(page.getByText("Carried QB",{exact:true})).toBeVisible();
    await expect(page.getByText("Empty",{exact:true})).toHaveCount(6);
  }
});


test("an entered NFL team can open a later player's picker after first kickoff", async ({page}) => {
  const players = [
    {slot:"QB1",card:"one",position:"QB",name:"Early player"},
    {slot:"WR1",card:"two",position:"WR",name:"Later player"},
  ];
  const cards=players.map((p,i)=>({id:p.card,player_id:p.card,position:p.position,name:p.name,sport:"nfl",team:"BUF",tier:"CORE",serial:1,
    status:"active",listed:false,kickoff:i===0?"2026-12-11T01:15:00Z":"2026-12-14T01:15:00Z"}));
  await page.route("https://fixture.invalid/**", route => {
    const url = new URL(route.request().url());
    if(url.pathname==="/script.js") return route.fulfill({contentType:"application/javascript",body:script});
    if(url.pathname==="/api/gridiron-rounds") return route.fulfill({json:{week:14,entered:true,serverTime:"2026-12-12T00:00:00Z",
      weeks:[{week:14,rolling:true,opens:"2026-12-01",locks:"2026-12-11T01:15:00Z",nextKickoff:"2026-12-14T01:15:00Z",final:false}],
      players:players.map(p=>({...p,tier:"CORE",tenths:10,points:null}))}});
    if(url.pathname==="/api/personal-team") return route.fulfill({json:{cards,configuration:config,rolling:true,
      serverTime:"2026-12-12T00:00:00Z",lockedSlots:["QB1"],revision:2,selections:players.map(({slot,card})=>({slot,card}))}});
    if(url.pathname==="/") return route.fulfill({contentType:"text/html",body:'<div id="root"></div><script src="/script.js"></script>'});
    return route.fulfill({status:404});
  });
  await page.goto("https://fixture.invalid/");
  await expect(page.getByRole("button",{name:"QB1: Early player"})).toContainText("Locked");
  await expect(page.getByRole("button",{name:"Clear team"})).toBeDisabled();
  const instructions = page.getByText(/Empty positions score zero\./);
  await expect(instructions).toBeVisible();
  const instructionsBox = await instructions.boundingBox();
  for (const name of ["Auto Fill", "Clear team", "Refresh scores"]) {
    const control = await page.getByRole("button", { name, exact: true }).boundingBox();
    expect(control).not.toBeNull();
    expect(control!.y + control!.height).toBeLessThanOrEqual(instructionsBox!.y + 1);
  }
  await page.getByRole("button",{name:"WR1: Later player"}).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});
