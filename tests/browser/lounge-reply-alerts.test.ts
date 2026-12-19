import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

// Headless Shell granted the permission but did not retain notifications in the local run.
// The full Chromium browser is part of the workflow's standard Playwright install.
test.use({ channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL || "chromium" });

test("a saved opt-out is preserved and browser push requires device permission", async ({
  page,
}) => {
  const script = await bundleCommunityFixture("tests/fixtures/locker-room.tsx");
  const prefs = {
    guidelines: "locker-room-v1",
    announcement: "anonymous",
    replies: false,
    giveaways: false,
    community: false,
    rare_pulls: false,
  };
  const actions: string[] = [];
  let deviceEnabled = false;
  await page.addInitScript(() => {
    const subscription = {
      endpoint: "https://fcm.googleapis.com/fixture",
      keys: {},
    };
    Object.defineProperty(navigator, "serviceWorker", {
      value: {
        getRegistration: async () => ({
          active: true,
          pushManager: {
            getSubscription: async () => subscription,
          },
        }),
      },
    });
    Object.defineProperty(Notification, "permission", { get: () => sessionStorage.getItem("permission") || "default" });
    Object.defineProperty(Notification, "requestPermission", { value: async () => {
      sessionStorage.setItem("permission", "granted");
      return "granted";
    } });
  });
  await page.route("https://fixture.invalid/**", async (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    if (pathname === "/api/locker-room/push") {
      if (req.method() === "GET")
        return route.fulfill({
          json: { available: true, publicKey: "testing" },
        });
      const { action } = req.postDataJSON();
      actions.push(action);
      if (action !== "status") deviceEnabled = action === "enable";
      return route.fulfill({ json: { enabled: deviceEnabled } });
    }
    if (pathname === "/api/locker-room") {
      if (req.method() === "POST") {
        const { action, input } = req.postDataJSON();
        if (action === "preferences") {
          prefs.replies = input.replies;
          if (input.giveaways !== undefined) prefs.giveaways = input.giveaways;
        }
        return route.fulfill({ json: { ok: true } });
      }
      return route.fulfill({
        json: {
          viewer: "fixture",
          messages: [],
          more: false,
          unread: [],
          warning: null,
          preferences: prefs,
        },
      });
    }
    if (pathname.endsWith("/events"))
      return route.fulfill({ contentType: "text/event-stream", body: "data: ready\n\n" });
    return route.fulfill({
      contentType: "text/html",
      body: '<div id="fixture-root"></div>',
    });
  });
  await page.goto("https://fixture.invalid/fantasy/social");
  await page.addScriptTag({ content: script });
  const toggle = page.getByRole("switch", { name: "Notifications" });
  const preferences = page.getByRole("button", { name: "Preferences" });
  await expect(toggle).not.toBeChecked();
  expect(actions).not.toContain("enable");
  await toggle.click();
  await expect(toggle).toBeChecked();
  expect(prefs.replies).toBe(true);
  expect(prefs.giveaways).toBe(false);
  await page.reload();
  await page.addScriptTag({ content: script });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  expect(prefs.replies).toBe(true);
  await preferences.click();
  const giveaways = page.getByLabel(/Notify me about giveaways/);
  await expect(giveaways).not.toBeChecked();
  await page.getByLabel(/Notify me when someone replies/).uncheck();
  await giveaways.check();
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect.poll(() => prefs.giveaways).toBe(true);
  expect(prefs.replies).toBe(false);
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  expect(prefs.replies).toBe(false);
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  expect(actions.filter((a) => a !== "status")).toEqual(["enable", "disable", "enable", "disable"]);
  await preferences.click();
  await giveaways.uncheck();
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect.poll(() => prefs.giveaways).toBe(false);
});

for (const scenario of ["allow", "already allowed", "decline", "opt out", "unavailable", "giveaways only"] as const) {
  test(`new Lounge member on a phone: ${scenario}`, async ({ page }) => {
    const resolve = createRequire(path.resolve("package.json")).resolve;
    const permission = scenario === "already allowed" ? "granted" : "prompt";
    const decision = scenario === "decline" ? "denied" : "granted";
    const script = await bundleCommunityFixture("tests/fixtures/locker-room.tsx", {
      [resolve("@capacitor/push-notifications")]: `
        let registered, permission = "${permission}";
        export const PushNotifications = {
          checkPermissions: async () => ({receive: permission}),
          requestPermissions: async () => {
            window.promptCount++;
            permission = "${decision}";
            return {receive: "${decision}"};
          },
          addListener: async (name, fn) => {
            if (name === "registration") registered = fn;
            return {remove: async () => {}};
          },
          register: async () => registered({value: "synthetic-token"})
        };`,
    });
    const platform = scenario === "allow" ? "ios" : "android";
    await page.addInitScript(platform => Object.assign(window, {
      CapacitorCustomPlatform: {name: platform},
      promptCount: 0,
      Capacitor: { PluginHeaders: [{name: "PushNotifications", methods: []}] },
    }), platform);
    let prefs: Record<string, unknown> | null = null;
    const enabled: boolean[] = [];
    let deviceEnabled = false;
    await page.route("https://fixture.invalid/**", async route => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      if (pathname === "/api/locker-room/push") {
        if (request.method() === "GET") return route.fulfill({
          json: {apns: platform === "ios", fcm: platform === "android" && scenario !== "unavailable"},
        });
        const {action} = request.postDataJSON();
        if (action === "enable") enabled.push(prefs?.replies === true || prefs?.company_alerts === true || prefs?.giveaways === true);
        if (action !== "status") deviceEnabled = action === "enable";
        return route.fulfill({json: {enabled: deviceEnabled}});
      }
      if (pathname === "/api/locker-room") {
        if (request.method() === "POST") {
          const {action, input} = request.postDataJSON();
          if (action === "preferences") prefs = {...input,company_alerts:input.companyAlerts};
          return route.fulfill({json: {ok: true}});
        }
        return route.fulfill({json: {viewer: "fixture", preferences: prefs, messages: [], more: false, unread: []}});
      }
      if (pathname.endsWith("/events")) return route.fulfill({contentType: "text/event-stream", body: ""});
      return route.fulfill({contentType: "text/html", body: '<div id="fixture-root"></div>'});
    });
    await page.goto("https://fixture.invalid/fantasy/social?newMember");
    await page.addScriptTag({content: script});
    const replies = page.getByLabel("Notify me when someone replies to my message");
    await expect(replies).toBeChecked();
    const giveaways = page.getByLabel(/Notify me about giveaways/);
    await expect(giveaways).not.toBeChecked();
    if (scenario === "opt out" || scenario === "giveaways only") await replies.uncheck();
    if (scenario === "opt out" || scenario === "giveaways only") await page.getByLabel("Send me push alerts for company announcements").uncheck();
    if (scenario === "giveaways only") await giveaways.check();
    await page.getByLabel("I accept the Lounge community guidelines.").check();
    await page.getByRole("button", {name: "Join the Lounge"}).click();
    await expect.poll(() => prefs?.replies).toBe(scenario !== "opt out" && scenario !== "giveaways only");
    await expect.poll(() => prefs?.giveaways === true).toBe(scenario === "giveaways only");
    if (scenario === "decline" || scenario === "unavailable") {
      await expect(page.getByRole("alert")).toHaveText(/off on this phone|currently unavailable/);
    } else {
      await expect(replies).toHaveCount(0);
    }
    expect(await page.evaluate(() => Reflect.get(window, "promptCount"))).toBe(
      scenario === "allow" || scenario === "decline" || scenario === "giveaways only" ? 1 : 0,
    );
    expect(enabled).toEqual(scenario === "allow" || scenario === "already allowed" || scenario === "giveaways only" ? [true] : []);
    if (scenario === "allow") {
      const preferences = page.getByRole("button", {name: "Preferences"});
      const save = page.getByRole("button", {name: "Save preferences"});
      await preferences.click();
      await replies.uncheck();
      await save.click();
      await expect.poll(() => prefs?.replies).toBe(false);
      await expect(replies).toHaveCount(0);
      await preferences.click();
      await expect(replies).not.toBeChecked();
      await save.click();
      await expect(replies).toHaveCount(0);
      expect(enabled).toEqual([true]);
      expect(await page.evaluate(() => Reflect.get(window, "promptCount"))).toBe(1);
      const toggle = page.getByRole("switch", {name: "Notifications"});
      await expect(toggle).toBeChecked();
      await toggle.click();
      await expect(toggle).not.toBeChecked();
      expect(deviceEnabled).toBe(false);
      await toggle.click();
      await expect(toggle).toBeChecked();
      expect(deviceEnabled).toBe(true);
    }
  });
}

test("a background browser push shows one private Lounge notification linked to the reply", async ({
  context,
  page,
}) => {
  const script = await readFile("public/sw.js", "utf8");
  const server = createServer((req, res) => {
    res.setHeader(
      "Content-Type",
      req.url === "/sw.js" ? "application/javascript" : "text/html",
    );
    res.end(req.url === "/sw.js" ? script : "<title>Fixture</title>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    await context.grantPermissions(["notifications"], { origin });
    const client = await context.newCDPSession(page);
    const ids = new Map<string, string>();
    client.on(
      "ServiceWorker.workerRegistrationUpdated",
      ({ registrations }) => {
        for (const r of registrations) ids.set(r.scopeURL, r.registrationId);
      },
    );
    await client.send("ServiceWorker.enable");
    await page.goto(origin);
    await page.evaluate(async () => {
      await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
    });
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state)).toBe("activated");
    await expect.poll(() => ids.has(origin + "/")).toBe(true);
    const id = crypto.randomUUID(),
      message = crypto.randomUUID();
    const push = {
      origin,
      registrationId: ids.get(origin + "/")!,
      data: JSON.stringify({ kind: "lounge", id, message, channel: "afl" }),
    };
    await client.send("ServiceWorker.deliverPushMessage", push);
    const notifications = () =>
      page.evaluate(async () =>
        (await (await navigator.serviceWorker.ready).getNotifications()).map(
          (n) => ({
            title: n.title,
            body: n.body,
            url: n.data.href,
            tag: n.tag,
          }),
        ),
      );
    await expect
      .poll(notifications)
      .toEqual([
        {
          title: "The Locker Room",
          body: "You have a Lounge update.",
          url: `/fantasy/social?channel=afl&focus=${message}#message-${message}`,
          tag: "lounge-" + id,
        },
      ]);
    await client.send("ServiceWorker.deliverPushMessage", push);
    await expect.poll(async () => (await notifications()).length).toBe(1);
    const giveawayId = crypto.randomUUID();
    await client.send("ServiceWorker.deliverPushMessage", {...push, data: JSON.stringify({
      kind: "lounge", channel: "main", id: giveawayId, message, giveaway: true,
    })});
    await expect.poll(notifications).toContainEqual({
      title: "Dynasty Deck giveaways & offers", body: "Open the Main Lounge to see the latest offer.",
      url: `/fantasy/social?channel=main&focus=${message}#message-${message}`, tag: "lounge-" + giveawayId,
    });
    for (const [category,title,body] of [
      ["mention","The Locker Room","You were mentioned in the Lounge."],
      ["community","Dynasty Deck company announcement","Read the update in Company announcements."],
    ]) {
      const alertId = crypto.randomUUID();
      await client.send("ServiceWorker.deliverPushMessage",{...push,data:JSON.stringify({kind:"lounge",id:alertId,message,channel:"main",category})});
      const channel = category === "community" ? "announcements" : "main";
      await expect.poll(notifications).toContainEqual({title,body,url:`/fantasy/social?channel=${channel}&focus=${message}#message-${message}`,tag:"lounge-"+alertId});
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
