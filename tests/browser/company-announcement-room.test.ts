import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

let script: string;
test.beforeAll(async () => { script = await bundleCommunityFixture("tests/fixtures/company-announcement-room.tsx"); });
const styles = [...readFileSync("src/app/layout.tsx","utf8").matchAll(/import "\.\/([^"\n]+\.css)"/g)]
  .map(m => readFileSync("src/app/" + m[1], "utf8")).concat(readFileSync("src/components/locker-room.module.css","utf8")).join("\n").replace(/:global\(([^)]+)\)/g,"$1");
for (const width of [360,1280]) test("Owner publishes a long announcement; members can read and react at " + width, async ({page}, info) => {
  await page.setViewportSize({ width, height:820 });
  let saved: {id:string; body:string; created:string; reactions:unknown[]; truncated:boolean} | undefined;
  const retries: string[] = [];
  const reactions: boolean[] = [];
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://fixture.invalid") return route.abort();
    if (url.pathname === "/script.js") return route.fulfill({ contentType:"application/javascript",body:script });
    if (url.pathname === "/style.css") return route.fulfill({ contentType:"text/css",body:styles });
    if (url.pathname === "/api/admin/locker-room") {
      const command = route.request().postDataJSON();
      expect(command.action).toBe("announce"); retries.push(command.key);
      if (retries.length === 1) return route.fulfill({status:503,json:{error:"Try publishing again."}});
      saved = {id:"d76d647d-e998-49df-b757-3da8679f0b7d",created:"2026-12-01T09:00:00Z",body:command.body,reactions:[],truncated:false};
      return route.fulfill({json:{id:saved.id}});
    }
    if (url.pathname === "/api/locker-room") {
      const request = route.request().postDataJSON();
      if (request.action === "presence") return route.fulfill({json:null});
      expect(request.action).toBe("reaction"); expect(request.input.messageId).toBe(saved?.id);
      reactions.push(request.input.selected); return route.fulfill({json:{ok:true}});
    }
    if (!route.request().isNavigationRequest()) return route.fulfill({status:404});
    return route.fulfill({contentType:"text/html",body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><body class="fantasy-mode"><div id="root"></div><script>window.post=' + JSON.stringify(saved || null) + '</script><script src="/script.js"></script>'});
  });
  await page.goto("https://fixture.invalid/fantasy/social");
  const entrance = page.getByRole("link",{name:/^Announcements\b/});
  await expect(entrance).toBeVisible();
  await expect(entrance).toHaveAttribute("href", "/fantasy/social?channel=announcements");
  await expect(page.getByRole("navigation",{name:"Lounge channels"}).getByRole("link")).toHaveCount(4);
  await entrance.click(); await expect(page.getByText("No announcements here yet.")).toBeVisible();
  await page.goto("https://fixture.invalid/admin/operations");
  await expect(page.getByLabel("Announcement text")).toBeHidden();
  await page.getByText("Company announcement", {exact:true}).click();
  const body = [
    "Round 14 update",
    "Gridiron team selection is open. Head to Play, choose Round 14 and check the seven players saved in your lineup. Your picks lock together at the first kickoff.",
    "You can revisit an earlier round to see how your team scored. Tap a player and flip the card to see the postgame stats behind their points. The round leaderboard updates after Docked publishes completed games.",
    "Looking for a replacement? Open the next round and select a card you own for that position. Save your team when you’re happy with the change.",
    "See you in the Main Lounge.",
  ].join("\n\n");
  await page.getByLabel("Announcement text").fill(body);
  await page.getByRole("button",{name:"Publish to Lounge"}).click();
  await expect(page.getByRole("alert")).toBeVisible(); await expect(page.getByLabel("Announcement text")).toHaveValue(body);
  await page.getByRole("button",{name:"Publish to Lounge"}).click();
  await expect(page.getByRole("link",{name:"View announcement"})).toBeVisible();
  expect(retries[0]).toBe(retries[1]);
  await page.goto("https://fixture.invalid/fantasy/social");
  await entrance.scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath("lounge-directory-"+width+".png")});
  await entrance.click();
  await expect(page.getByRole("link",{name:"Read full announcement"})).toBeVisible();
  await page.screenshot({path:info.outputPath("company-announcement-"+width+".png")});
  await page.getByRole("link",{name:"Read full announcement"}).click();
  await expect(page.getByText(/See you in the Main Lounge\./)).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0); await expect(page.getByRole("button",{name:/reply|send|publish/i})).toHaveCount(0);
  await page.getByRole("button",{name:"Like",exact:true}).click();
  const liked=page.getByRole("button",{name:"Like, 1",exact:true}); await expect(liked).toHaveAttribute("aria-pressed","true");
  await liked.click(); await expect(page.getByRole("button",{name:"Like",exact:true})).toHaveAttribute("aria-pressed","false");
  expect(reactions).toEqual([true,false]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
