import { test, expect, type Locator } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import type { LoungeMessage } from "../../src/core/locker-room";

test("room directory shows active members, unread rooms and links to personal chats and mentions", async ({page}, testInfo) => {
  const script = await bundleCommunityFixture("tests/fixtures/locker-room.tsx");
  const contact = {id:"33333333-3333-4333-8333-333333333333",handle:"scout"};
  const texts: string[] = [];
  await page.route("https://fixture.invalid/**", async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const scope = url.searchParams.get("scope");
    if (path === "/api/locker-room" && route.request().method() === "POST" && route.request().postDataJSON().action === "direct-message") {
      const input = route.request().postDataJSON().input;
      expect(input.peer).toBe(contact.id);
      texts.push(input.body);
      return route.fulfill({json:{viewer:"fixture",id:"sent"}});
    }
    if (scope === "direct-search") return route.fulfill({json:{viewer:"fixture",members:url.searchParams.get("q")==="sco" ? [contact] : []}});
    if (scope === "direct-inbox") return route.fulfill({json:{viewer:"fixture",rooms:texts.length ? [{...contact,preview:texts[0]}] : [], next:null}});
    if (scope === "direct-thread") return route.fulfill({json:{viewer:"fixture",peer:contact,canSend:true,agreed:true,next:null,
      messages:texts.map((body,i)=>({id:String(i),mine:true,body,sent:"2026-12-11T00:00:00Z"}))}});
    if (path === "/api/marketplace/conversations") return route.fulfill({json:{member:"fixture",result:{
      rooms:[{id:"sample",name:"Trade card",serial:2,otherName:"@scout",open:true,listing:"card",asking:100}],
      messages:url.searchParams.has("room") ? [{id:"msg",sent:"2026-12-11T00:00:00Z",kind:"message",body:"Interested in swapping?"}] : []
    }}});
    if (path === "/api/locker-room/events") return route.fulfill({contentType:"text/event-stream",body:"data: ready\n\n"});
    if (path === "/api/locker-room" && !scope && route.request().method()==="GET") return route.fulfill({json:{
      messages:[{id:"55555555-5555-4555-8555-555555555555",displayName:"Scout",profileId:contact.id,handle:contact.handle,
        channel:"main",created:"2026-12-11T01:01:00Z",body:"See you at kickoff",card:null,announcement:false,replyTo:null,reactions:[]}],
      more:false,unread:[],warning:null,
    }});
    if (path === "/api/locker-room") return route.fulfill({ json: {
      viewer:"fixture", members:[{name:"Scout",handle:"scout",room:"afl",chatPeer:contact.id}], counts:{lobby:0,main:0,afl:1,nfl:0,nrl:0},
    } });
    if (path.startsWith("/brand/")) {
      const image = await readFile((process.env.DOCKED_TEST_PUBLIC ?? "public") + path).catch(() => null);
      return image ? route.fulfill({body:image,contentType:"image/webp"}) : route.fulfill({status:404});
    }
    return route.fulfill({contentType:"text/html",body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#071321"><div id="fixture-root"></div>'});
  });
  await page.setViewportSize({width:360,height:740});
  await page.goto("https://fixture.invalid/fantasy/social?directory&shell");
  await page.evaluate(() => Object.assign(window, {demoPath:"/fantasy/social"}));
  const layout = await readFile("src/app/layout.tsx", "utf8");
  for (const match of layout.matchAll(/import "\.\/([^"\n]+\.css)"/g)) {
    await page.addStyleTag({content:await readFile("src/app/" + match[1], "utf8")});
  }
  for (const component of ["locker-room", "direct-chats"]) {
    const css = await readFile("src/components/" + component + ".module.css", "utf8");
    await page.addStyleTag({content: css.replace(/:global\(([^)]+)\)/g, "$1")});
  }
  await page.addScriptTag({content:script});
  const rooms = page.getByRole("navigation",{name:"Lounge channels"});
  await expect(rooms.getByRole("link")).toHaveCount(4);
  await expect(rooms).not.toContainText(/\b(?:AFL|NFL|NRL|NBA)\b/);
  await expect(rooms.getByRole("link",{name:/Aussie Rules/})).toHaveAttribute("href","/fantasy/social?channel=afl");
  await expect(rooms.getByRole("link",{name:/Aussie Rules/})).toContainText("1 online");
  await expect(page.getByText("Weekend pack news")).toBeVisible();
  if (process.env.DOCKED_DIRECTORY_PREVIEW) await page.screenshot({path:process.env.DOCKED_DIRECTORY_PREVIEW});
  await page.getByRole("button",{name:"1 online"}).click();
  await expect(page.getByRole("dialog")).toContainText("@scout · Aussie Rules");
  await expect(page.getByRole("dialog").getByRole("link",{name:"Message @scout"}))
    .toHaveAttribute("href","/fantasy/social?view=chats&peer="+contact.id);
  await page.keyboard.press("Escape");
  await page.getByRole("button",{name:"My chats"}).click();
  await expect(rooms).toHaveCount(0);
  await page.evaluate(() => document.body.classList.add("fantasy-mode"));
  const activeTab = page.locator('button[aria-pressed="true"]').filter({ hasText: "My chats" });
  async function checkAction(button: Locator, screen: "inbox" | "message") {
    for (const theme of ["light", "dark"]) {
      await page.evaluate(value => { document.documentElement.dataset.appearance = value; }, theme);
      const property = theme === "dark" ? "background-image" : "background-color";
      const expected = await activeTab.evaluate((el, key) => getComputedStyle(el).getPropertyValue(key), property);
      expect(expected).toContain(theme === "dark" ? "linear-gradient" : "rgb(16, 90, 167)");
      if (screen === "inbox") await expect(button).toHaveCSS(property, expected);
      else await expect(button).toHaveCSS("background-color", "rgb(9, 105, 188)");
      await expect(button).toHaveCSS("color", "rgb(255, 255, 255)");
      if (theme === "dark") await page.screenshot({ path: testInfo.outputPath(screen + ".png") });
    }
  }
  const newChat = page.getByRole("button", { name: "Start a chat" });
  await checkAction(newChat, "inbox");
  await newChat.click();
  await page.getByRole("searchbox").fill("zzzz");
  await expect(page.getByRole("status")).toContainText("No matching members");
  await page.getByRole("searchbox").fill("@SCO");
  await page.getByRole("dialog",{name:"New chat"}).getByRole("button",{name:/@scout/}).click();
  const thread=page.getByRole("dialog",{name:"@scout"});
  const send = thread.getByRole("button", { name: "Send message", exact: true });
  await expect(send).toBeDisabled();
  await expect(send).toHaveCSS("background-image", "none");
  await thread.getByRole("textbox",{name:"Message"}).fill("Good game!");
  await checkAction(send, "message");
  await send.click();
  await expect(thread.getByRole("log")).toContainText("Good game!");
  await thread.getByRole("button",{name:"Back to My chats"}).click();
  await page.getByRole("region",{name:"Direct chats"}).getByRole("button",{name:/Good game!/}).click();
  await expect(thread.getByRole("log")).toContainText("Good game!");
  await thread.getByRole("button",{name:"Back to My chats"}).click();
  expect(texts).toEqual(["Good game!"]);
  await page.getByRole("button",{name:/Trade card/}).click();
  await expect(page.getByRole("dialog")).toContainText("Interested in swapping?");
  await page.getByRole("dialog").getByRole("button",{name:/close/i}).first().click();
  await expect(page.getByRole("button",{name:/Trade card/})).toBeVisible();
  await page.getByRole("button",{name:"Mentions"}).click();
  await expect(page.getByRole("link",{name:/Great pull/})).toHaveAttribute("href",/channel=nrl&focus=2222/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto("https://fixture.invalid/fantasy/social?channel=main");
  await page.addScriptTag({content:script});
  const author = page.getByRole("link",{name:"Message @scout",exact:true});
  const target = "/fantasy/social?view=chats&peer="+contact.id;
  await expect(author).toHaveAttribute("href",target);
  await expect(page.getByRole("link",{name:"Chat with @scout"})).toHaveAttribute("href",target);
  await author.click();
  await page.waitForURL(url=>url.searchParams.get("peer")===contact.id);
  await page.addScriptTag({content:script});
  await expect(thread.getByRole("log")).toContainText("Good game!");
  expect(texts).toEqual(["Good game!"]);
  await thread.getByRole("button",{name:"Back to My chats"}).click();
  await expect.poll(()=>new URL(page.url()).searchParams.has("peer")).toBe(false);
  await expect(page.getByRole("switch",{name:"Direct message alerts on this phone"})).toBeVisible();
});

test("mobile Lounge posting, reaction, channel choices and reconnection refresh", async ({
  page,
  context,
}) => {
  const script = await bundleCommunityFixture("tests/fixtures/locker-room.tsx");
  const now = new Date("2026-11-23T02:00:00Z");
  await page.clock.setFixedTime(now);
  const rows: LoungeMessage[] = [864000, 86400, 1800, 10].map((seconds, i) => ({
    id: crypto.randomUUID(),
    announcement: false,
    channel: "main",
    displayName: ["Mika", "River", "Scout", "River"][i],
    handle: ["mika","river","scout","river"][i],
    profileId: ["member-a", "second", "member-c", "second"][i],
    created: new Date(+now - seconds * 1000).toISOString(),
    body: [
      "Ready for the draft?",
      "Team saved.",
      "Anyone pulled a ruck?",
      "Great card!",
    ][i],
    replyTo: null,
    card: null,
    reactions: [],
  }));
  const safetyActions: string[] = [];
  const prefs = {
    guidelines: "locker-room-v1",
    announcement: "anonymous",
    replies: false,
    rare_pulls: false,
    community: false,
  };
  await page.route("https://fixture.invalid/**", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (
      url.pathname === "/brand/docked/logos/docked-wordmark-compact-400w.webp"
    )
      return route.fulfill({
        path: "public" + url.pathname,
        contentType: "image/webp",
      });
    if (url.pathname === "/api/locker-room/events")
      return route.fulfill({
        contentType: "text/event-stream",
        body: "data: ready\n\n",
      });
    if (url.pathname === "/api/locker-room") {
      if (url.searchParams.get("scope") === "reactions") {
        expect(url.searchParams.get("message")).toBe(rows.at(-1)!.id);
        expect(url.searchParams.get("emoji")).toBe("🔥");
        return route.fulfill({json: {names: ["Tester"], next: null}});
      }
      if (req.method() === "POST") {
        const { action, input } = req.postDataJSON();
        if (action === "presence") return route.fulfill({json:{
          viewer:"fixture",members:[{name:"River",handle:"river",room:"main"}],counts:{main:1,nfl:0,afl:0,nrl:0,lobby:0},
        }});
        if (action === "send")
          rows.push({
            id: input.requestId,
            announcement: false,
            channel: "main",
            displayName: "Tester",
            profileId: "fixture",
            created: now.toISOString(),
            body: input.body,
            replyTo: null,
            card: null,
            reactions: [],
          });
        if (action === "reaction")
          rows.find((r) => r.id === input.messageId)!.reactions = input.selected
            ? [{ emoji: input.emoji, total: 1, mine: true }]
            : [];
        if (action === "safety") safetyActions.push(input.action);
        return route.fulfill({ json: { ok: true } });
      }
      return route.fulfill({
        json: {
          messages: rows,
          more: false,
          unread: ["afl"],
          warning: null,
          preferences: prefs,
        },
      });
    }
    return route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body class="fantasy-mode" style="background:#0a1322;margin:0"><div id="fixture-root"></div></body>',
    });
  });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("https://fixture.invalid/fantasy/social?founder&shell");
  await page.evaluate(() => Object.assign(window, {demoPath: "/fantasy/social"}));
  await page.locator("html").evaluate(el => el.classList.add("docked-native"));
  const layout = await readFile("src/app/layout.tsx", "utf8");
  const styles = [...layout.matchAll(/import "\.\/([^"\n]+\.css)"/g)].map(
    (m) => "src/app/" + m[1],
  );
  for (const file of [...styles, "src/components/locker-room.module.css"]) {
    await page.addStyleTag({
      content: (await readFile(file, "utf8")).replace(
        /:global\(([^)]+)\)/g,
        "$1",
      ),
    });
  }
  await page.addScriptTag({ content: script });
  await expect(page.getByLabel("Post and react as")).toBeVisible();
  const people = page.getByRole("button", { name: "1 online" });
  const toggle = page.getByRole("switch", { name: "Notifications" });
  await people.click();
  await expect(page.getByRole("dialog", {name:"Online members"})).toContainText("@river");
  await page.getByRole("button", {name:"Close member list"}).click();
  expect(Math.abs((await toggle.boundingBox())!.y - (await people.boundingBox())!.y)).toBeLessThan(5);
  const preferences = page.getByRole("button", { name: "Preferences" });
  const settings = page.getByRole("dialog", { name: "Lounge preferences" });
  for (const height of [740, 420]) {
    await page.getByRole("textbox").focus();
    await page.setViewportSize({width: 360, height});
    if (height === 420) {
      await expect(page.getByRole("button", {name:"Done", exact:true})).toBeVisible();
      await expect(toggle).toBeHidden();
      await expect(people).toBeHidden();
      await expect(page.locator(".app-footnote")).toBeHidden();
      expect((await page.locator(".timeline").boundingBox())!.height).toBeGreaterThan(220);
    }
    await preferences.click();
    await expect(settings).toBeVisible();
    const rect = (await settings.boundingBox())!;
    expect(rect.y).toBeGreaterThanOrEqual(43);
    expect(rect.y + rect.height).toBeLessThanOrEqual(height - 47);
    expect(rect.height).toBeGreaterThan(200);
    const save = settings.getByRole("button", { name: "Save preferences" });
    await save.scrollIntoViewIfNeeded();
    await expect(save).toBeInViewport({ratio: 1});
    await expect(settings.getByRole("button", {name: "Close"})).toBeInViewport({ratio: 1});
    if (height === 740) await page.keyboard.press("Escape");
    else await settings.getByRole("button", {name: "Close"}).click();
    await expect(settings).toHaveCount(0);
    await expect(page.getByRole("textbox")).toBeEditable();
  }
  await page.setViewportSize({width: 360, height: 740});
  await expect(toggle).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Main Lounge", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", {name:"Choose a Lounge"})).toHaveAttribute("href","/fantasy/social");
  await expect(page.getByRole("link", { name: /NBA/ })).toHaveCount(0);
  await page.getByRole("textbox").fill("Hello @ri");
  // Some Android WebViews only shrink and pan the visual viewport.
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperties(viewport, {
      height: {configurable:true, value:410}, offsetTop: {configurable:true, value:27},
    });
    viewport.dispatchEvent(new Event("resize"));
    viewport.dispatchEvent(new Event("scroll"));
  });
  await expect(page.getByRole("button", {name:"Done", exact:true})).toBeVisible();
  const send = page.getByRole("button", {name:"Send",exact:true});
  await expect(send).toBeEnabled();
  await expect(page.getByRole("button", {name:"Great card!",exact:true})).toBeInViewport();
  const sendBox = (await send.boundingBox())!;
  expect(sendBox.y + sendBox.height).toBeLessThanOrEqual(437);
  expect((await page.locator(".timeline").boundingBox())!.height).toBeGreaterThan(200);
  expect(await send.evaluate(el => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  })).toBe(true);
  if (process.env.DOCKED_CHAT_PREVIEW)
    await page.screenshot({path:process.env.DOCKED_CHAT_PREVIEW.replace(/\.png$/, "-typing.png")});
  await page.getByRole("button",{name:"@river",exact:true}).click();
  await expect(page.getByRole("textbox")).toHaveValue("Hello @river ");
  await expect(page.getByRole("textbox")).toBeFocused();
  await page.getByRole("button", {name:"Done",exact:true}).click();
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Reflect.deleteProperty(viewport, "height");
    Reflect.deleteProperty(viewport, "offsetTop");
    viewport.dispatchEvent(new Event("resize"));
  });
  await expect(toggle).toBeVisible();
  await expect(page.getByLabel("Post and react as")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveValue("Hello @river ");
  await page.getByRole("textbox").fill("First pull!");
  await page.setViewportSize({width: 360, height: 420});
  await expect(page.getByRole("button", {name:"Done",exact:true})).toBeVisible();
  await send.click();
  await expect(page.locator("article").last()).toContainText("First pull!");
  await expect(page.getByRole("textbox")).toBeFocused();
  await expect(page.getByRole("textbox")).toHaveValue("");
  await page.setViewportSize({width: 360, height: 740});
  expect(rows).toHaveLength(5);
  for (const value of ["10d", "1d", "30m", "10s"])
    await expect(
      page.locator("time").getByText(value, { exact: true }),
    ).toBeVisible();
  await page.clock.setFixedTime(new Date(+now + 1000));
  await expect(
    page.locator("time").getByText("11s", { exact: true }),
  ).toBeVisible();
  const own = page.getByRole("button", { name: "First pull!", exact: true });
  const other = page.getByRole("button", { name: "Great card!", exact: true });
  const dialog = page.getByRole("dialog", { name: "Message actions" });
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "🔥", exact: true }),
  ).toHaveCount(0);
  await own.click();
  await expect(dialog.getByRole("button", {name:"🎉",exact:true})).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Block member" }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "🔥", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const badge = page.getByRole("button", { name: "🔥 1, see who reacted" });
  await expect(badge).toBeVisible();
  if (process.env.DOCKED_CHAT_PREVIEW)
    await page.screenshot({ path: process.env.DOCKED_CHAT_PREVIEW });
  await badge.click();
  await expect(dialog.getByRole("region", {name: "Members who reacted"})).toContainText("Tester");
  await expect(
    dialog.getByRole("button", { name: "🔥", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "🔥", exact: true }).click();
  await expect(badge).toHaveCount(0);
  await other.focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  if (process.env.DOCKED_CHAT_PREVIEW)
    await page.screenshot({
      path: process.env.DOCKED_CHAT_PREVIEW.replace(/\.png$/, "-actions.png"),
    });
  await page.keyboard.press("Escape");
  await expect(other).toBeFocused();
  await other.click();
  await dialog.getByRole("button", { name: "Report message" }).click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(safetyActions).toEqual([]);
  await other.click();
  await dialog.getByRole("button", { name: "Report message" }).click();
  await dialog.getByRole("combobox").selectOption("spam");
  await dialog.getByRole("button", { name: "Send report" }).click();
  await other.click();
  await dialog.getByRole("button", { name: "Block member" }).click();
  await dialog.getByRole("button", { name: "Confirm block" }).click();
  expect(safetyActions).toEqual(["report-message", "block"]);
  await other.click();
  await dialog.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(
    page.getByRole("button", { name: /Reply to River/ }),
  ).toBeVisible();
  await page.getByRole("textbox").focus();
  await page.setViewportSize({ width: 360, height: 420 });
  await expect(page.getByRole("textbox")).toBeInViewport();
  await context.setOffline(true);
  rows.push({
    ...rows[0],
    id: crypto.randomUUID(),
    body: "Arrived while offline",
  });
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator("article").last()).toContainText(
    "Arrived while offline",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

for (const personalName of ["BGFC", "Barry"]) test(`${personalName} chooses a Lounge identity for posts and reactions`, async ({page}) => {
  const script = await bundleCommunityFixture("tests/fixtures/locker-room.tsx");
  const row: LoungeMessage = {
    id: crypto.randomUUID(), channel: "main", body: "Another member's card",
    profileId: "other", displayName: "Other member", created: new Date().toISOString(),
    replyTo: null, card: null, announcement: false, reactions: [],
  };
  const commands: {action: string; input: {asDocked?: boolean; selected?: boolean; body?: string}}[] = [];
  await page.route("https://fixture.invalid/**", async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (path.endsWith("/events")) return route.fulfill({contentType: "text/event-stream", body:"data: ready\n\n"});
    if (path === "/api/locker-room") {
      if (req.method() === "POST") {
        const cmd = req.postDataJSON();
        if (["reaction","send"].includes(cmd.action)) commands.push(cmd);
        if (cmd.action === "reaction") row.reactions = [{emoji:"👍",total:1,mine:true,mineAsDocked:!!cmd.input.asDocked}];
        return route.fulfill({json:{ok:true}});
      }
      return route.fulfill({json:{viewer:"fixture",personalNameForOfficial:personalName,unread:[],messages:[row],more:false,preferences:{guidelines:"locker-room-v1"}}});
    }
    return route.fulfill({contentType:"text/html",body:'<div id="fixture-root"></div>'});
  });
  await page.goto("https://fixture.invalid/fantasy/social?founder");
  await page.addScriptTag({content:script});
  const chooser = page.getByLabel("Post and react as");
  await expect(chooser).toHaveValue("personal");
  await expect(chooser.locator("option:checked")).toHaveText(personalName);
  await chooser.selectOption("docked");
  await page.getByRole("textbox").fill("From Docked");
  await page.getByRole("button",{name:"Send",exact:true}).click();
  const message = page.getByRole("button",{name:row.body,exact:true});
  const thumb = page.getByRole("button",{name:"👍",exact:true});
  await message.click();
  await thumb.click();
  await expect(page.getByRole("button",{name:"👍 1, see who reacted"})).toBeVisible();
  await chooser.selectOption("personal");
  await message.click();
  await expect(thumb).toHaveAttribute("aria-pressed","false");
  await thumb.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("textbox").fill("From " + personalName);
  await page.getByRole("button",{name:"Send",exact:true}).click();
  await expect.poll(() => commands.map(c => [c.action, !!c.input.asDocked, c.input.selected ?? c.input.body])).toEqual([
    ["send",true,"From Docked"],["reaction",true,true],["reaction",false,true],["send",false,"From " + personalName],
  ]);
});
