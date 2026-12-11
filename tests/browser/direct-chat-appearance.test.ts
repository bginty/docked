import { expect, test } from "@playwright/test";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

test("a conversation groups consecutive messages with the sender’s photo or initials", async ({ page }) => {
  const script = await bundleCommunityFixture("tests/fixtures/direct-chat-appearance.tsx");
  const peer = { id: "peer", handle: "coach_lane", avatarUrl: "/api/community?view=media&id=picture&variant=avatar" };
  const self = { handle: "river_club", avatarUrl: null };
  const messages = ["How is your lineup?", "Ready for this round?", "All set!"].map((body, index) => ({
    id: String(index), mine: index === 2, body, sent: "2026-12-11T09:04:00Z",
  }));
  const photo = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/WHsAAAAASUVORK5CYII=", "base64");
  await page.route("https://chat.invalid/**", async route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: '<div id="root"></div><script src="/app.js"></script>' });
    if (url.pathname === "/app.js") return route.fulfill({ contentType: "text/javascript", body: script });
    if (url.pathname === "/api/community") return route.fulfill({ contentType: "image/png", body: photo });
    if (url.searchParams.get("scope") === "direct-inbox") return route.fulfill({ json: { viewer: "member", rooms: [{ ...peer, preview: "All set!" }] } });
    if (url.searchParams.get("scope") === "direct-thread") return route.fulfill({ json: { viewer: "member", self, peer, messages, canSend: true, agreed: true } });
    return route.fulfill({ json: {} });
  });

  await page.goto("https://chat.invalid/");
  const contact = page.getByRole("button", { name: /coach_lane/ });
  await expect(contact.locator(".member-photo img")).toHaveCount(1);
  await contact.click();
  await expect(page.getByRole("link", { name: "View profile for @coach_lane" })).toHaveAttribute("href", "/profile/coach_lane");
  const transcript = page.getByRole("log", { name: "Private messages" });
  await expect(transcript.locator(".member-photo")).toHaveCount(2);
  await expect(transcript.locator(".member-photo img")).toHaveCount(1);
  await expect(transcript.locator(".member-photo").last()).toHaveText("RC");
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("Good luck");
  await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
  await page.getByRole("button", { name: "Back to My chats" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("an outgoing bubble appears before confirmation, retries once with the same key, then shows Seen", async ({page}) => {
  const script = await bundleCommunityFixture("tests/fixtures/direct-chat-appearance.tsx");
  const peer = { id: "peer", handle: "coach_lane" };
  const attempts: string[] = [];
  let seen = false;
  let saved = false;
  let threadLoads = 0;
  let release!: () => void;
  const waitForResponse = new Promise<void>(r => { release = r; });
  const sentAt = new Date().toISOString();
  await page.route("https://chat.invalid/**", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: '<div id="root"></div><script src="/app.js"></script>' });
    if (url.pathname === "/app.js") return route.fulfill({ contentType: "text/javascript", body: script });
    if (url.searchParams.get("scope") === "direct-inbox") return route.fulfill({json:{ viewer:"member", rooms:[peer] }});
    if (url.searchParams.get("scope") === "direct-thread") {
      threadLoads++;
      return route.fulfill({json:{viewer:"member",peer,canSend:true,agreed:true,messages:saved ? [{
        id:"server-id",requestId:attempts[0],mine:true,body:"On my way",sent:sentAt,seen,
      }] : []}});
    }
    if (req.method() === "POST" && req.postDataJSON().action === "direct-message") {
      attempts.push(req.postDataJSON().input.request);
      if (attempts.length === 1) {
        await waitForResponse;
        return route.fulfill({status:503,json:{error:"Unavailable"}});
      }
      saved = true;
      return route.fulfill({json:{viewer:"member",id:"server-id",sent:sentAt}});
    }
    return route.fulfill({json:{}});
  });
  await page.goto("https://chat.invalid/");
  await page.getByRole("button",{name:/coach_lane/}).click();
  const composer = page.getByRole("textbox",{name:"Message",exact:true});
  const log = page.getByRole("log",{name:"Private messages"});
  await composer.fill("On my way");
  await page.getByRole("button",{name:"Send message"}).click();
  await expect(log.getByText("On my way",{exact:false})).toHaveCount(1);
  await expect(log).toContainText("Sending…");
  await composer.fill("Next message");
  release();
  await expect(log).toContainText("Unconfirmed");
  await log.getByRole("button",{name:"Retry send"}).click();
  await expect(log).toContainText("· Sent");
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toBe(attempts[1]);
  await expect(composer).toHaveValue("Next message");
  expect(threadLoads).toBe(1);
  seen = true;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(log).toContainText("· Seen");
  await expect(log.getByText("On my way",{exact:false})).toHaveCount(1);
});

test("only visible incoming messages in the foreground conversation are marked seen", async ({page}) => {
  const script = await bundleCommunityFixture("tests/fixtures/direct-chat-appearance.tsx");
  const peer = { id:"peer", handle:"coach_lane" };
  const messages = Array.from({length:18}, (_,i) => ({
    id:"m"+i, mine:i===17, sent:"2026-12-11T09:03:00Z", body:"Message "+i, seen:false,
  }));
  const batches: string[][] = [];
  await page.addInitScript(() => { document.hasFocus = () => false; });
  await page.route("https://chat.invalid/**", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.pathname === "/") return route.fulfill({contentType:"text/html",body:
      '<style>[role=log]{height:140px;width:260px;overflow:auto}.messageRow{height:48px}.day,.stamp{display:block;height:15px}</style><div id="root"></div><script src="/app.js"></script>'});
    if (url.pathname === "/app.js") return route.fulfill({contentType:"text/javascript",body:script});
    if (url.searchParams.get("scope")==="direct-inbox") return route.fulfill({json:{viewer:"member",rooms:[peer]}});
    if (url.searchParams.get("scope")==="direct-thread") return route.fulfill({json:{viewer:"member",peer,messages,canSend:true,agreed:true}});
    if (req.method()==="POST" && req.postDataJSON().action==="direct-seen") {
      expect(req.postDataJSON().input.peer).toBe("peer");
      batches.push(req.postDataJSON().input.ids);
      return route.fulfill({json:{viewer:"member",ok:true}});
    }
    return route.fulfill({json:{}});
  });
  await page.goto("https://chat.invalid/");
  await page.getByRole("button",{name:/coach_lane/}).click();
  const log = page.getByRole("log");
  await expect(log).toContainText("Message 17");
  await page.waitForTimeout(650);
  expect(batches).toHaveLength(0);
  await page.evaluate(() => { document.hasFocus = () => true; window.dispatchEvent(new Event("focus")); });
  await expect.poll(() => batches.flat()).toContain("m16");
  expect(batches.flat()).not.toContain("m0");
  expect(batches.flat()).not.toContain("m17");
  await log.evaluate(el => { el.scrollTop = 0; });
  await expect.poll(() => batches.flat()).toContain("m0");
  await page.getByRole("button",{name:"Back to My chats"}).click();
  expect(new Set(batches.flat()).size).toBe(batches.flat().length);
});
