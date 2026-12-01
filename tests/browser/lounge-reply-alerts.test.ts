import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

test("reply alerts require an explicit preference and separate device permission", async ({
  page,
}) => {
  const script = await bundleCommunityFixture("tests/fixtures/locker-room.tsx");
  const prefs = {
    guidelines: "locker-room-v1",
    announcement: "anonymous",
    replies: false,
    community: false,
    rare_pulls: false,
  };
  const actions: string[] = [];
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
    Object.defineProperty(Notification, "requestPermission", {
      value: async () => "granted",
    });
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
      return route.fulfill({ json: { enabled: action === "enable" } });
    }
    if (pathname === "/api/locker-room") {
      if (req.method() === "POST") {
        const { action, input } = req.postDataJSON();
        if (action === "preferences") prefs.replies = input.replies;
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
      return route.fulfill({ contentType: "text/event-stream", body: "" });
    return route.fulfill({
      contentType: "text/html",
      body: '<div id="fixture-root"></div>',
    });
  });
  await page.goto("https://fixture.invalid/fantasy/social");
  await page.addScriptTag({ content: script });
  await page.getByRole("button", { name: "Preferences" }).click();
  await expect(
    page.getByText("Enable the Lounge categories you selected on this device."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Enable push on this device" }),
  ).toHaveCount(0);
  await page.getByLabel("Notify me when someone replies to my message").check();
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect.poll(() => prefs.replies).toBe(true);
  expect(actions).not.toContain("enable");
  await page
    .getByRole("button", { name: "Enable push on this device" })
    .click();
  await expect(
    page.getByRole("button", { name: "Disable push on this device" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Disable push on this device" })
    .click();
  await expect(
    page.getByRole("button", { name: "Enable push on this device" }),
  ).toBeVisible();
  expect(actions.filter((a) => a !== "status")).toEqual(["enable", "disable"]);
});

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
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
