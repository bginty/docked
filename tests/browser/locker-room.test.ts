import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import type { LoungeMessage } from "../../src/core/locker-room";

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
      body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body class="fantasy-mode" style="background:#0a1322;margin:0"><div class="community-shell"><div class="app-workspace"><div class="app-content" id="fixture-root"></div></div></div></body>',
    });
  });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("https://fixture.invalid/fantasy/social?founder");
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
  const roomTabs = page.getByRole("navigation", { name: "Lounge channels" });
  const toggle = page.getByRole("switch", { name: "Notifications" });
  const tabsBox = (await roomTabs.boundingBox())!;
  expect((await toggle.boundingBox())!.y).toBeGreaterThanOrEqual(tabsBox.y + tabsBox.height - 1);
  const preferences = page.getByRole("button", { name: "Preferences" });
  const settings = page.getByRole("dialog", { name: "Lounge preferences" });
  for (const height of [740, 420]) {
    await page.setViewportSize({width: 360, height});
    await page.locator(".community-shell").evaluate((el, open) => el.setAttribute("data-keyboard-open", String(open)), height === 420);
    await page.getByRole("textbox").focus();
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
  await page.locator(".community-shell").evaluate(el => el.removeAttribute("data-keyboard-open"));
  await expect(
    page.getByRole("heading", { name: "The Locker Room", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /AFL/ })).toContainText("●");
  await expect(page.getByRole("link", { name: /NBA/ })).toHaveCount(0);
  await page.getByRole("textbox").fill("Hello @ri");
  await page.getByRole("button",{name:"@river",exact:true}).click();
  await expect(page.getByRole("textbox")).toHaveValue("Hello @river ");
  await page.getByRole("textbox").fill("First pull!");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator("article").last()).toContainText("First pull!");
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

test("founder chooses Docked or BGFC for a normal post and a reaction", async ({page}) => {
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
      return route.fulfill({json:{viewer:"fixture",personalNameForOfficial:"BGFC",unread:[],messages:[row],more:false,preferences:{guidelines:"locker-room-v1"}}});
    }
    return route.fulfill({contentType:"text/html",body:'<div id="fixture-root"></div>'});
  });
  await page.goto("https://fixture.invalid/fantasy/social?founder");
  await page.addScriptTag({content:script});
  const chooser = page.getByLabel("Post and react as");
  await expect(chooser).toHaveValue("personal");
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
  await page.getByRole("textbox").fill("From BGFC");
  await page.getByRole("button",{name:"Send",exact:true}).click();
  await expect.poll(() => commands.map(c => [c.action, !!c.input.asDocked, c.input.selected ?? c.input.body])).toEqual([
    ["send",true,"From Docked"],["reaction",true,true],["reaction",false,true],["send",false,"From BGFC"],
  ]);
});
