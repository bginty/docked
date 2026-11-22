import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import type { LoungeMessage } from "../../src/core/locker-room";

test("mobile Lounge posting, reaction, channel choices and reconnection refresh", async ({
  page,
  context,
}) => {
  const script = await bundleCommunityFixture("tests/fixtures/locker-room.tsx");
  const rows: LoungeMessage[] = [];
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
    if (url.pathname === "/api/locker-room/events")
      return route.fulfill({
        contentType: "text/event-stream",
        body: "data: ready\n\n",
      });
    if (url.pathname === "/api/locker-room") {
      if (req.method() === "POST") {
        const { action, input } = req.postDataJSON();
        if (action === "send")
          rows.push({
            id: input.requestId,
            announcement: false,
            channel: "main",
            displayName: "Tester",
            profileId: "fixture",
            created: new Date().toISOString(),
            body: input.body,
            replyTo: null,
            card: null,
            reactions: [],
          });
        if (action === "reaction")
          rows[0].reactions = [{ emoji: input.emoji, total: 1, mine: true }];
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
      body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="fixture-root"></div>',
    });
  });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("https://fixture.invalid/fantasy/social");
  await page.addStyleTag({
    content: await readFile("src/components/locker-room.module.css", "utf8"),
  });
  await page.addScriptTag({ content: script });
  await expect(
    page.getByRole("heading", { name: "The Locker Room", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /AFL/ })).toContainText("●");
  await expect(page.getByRole("link", { name: /NBA/ })).toHaveCount(0);
  await page.getByRole("textbox").fill("First pull!");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator("article")).toContainText("First pull!");
  expect(rows).toHaveLength(1);
  await page.getByRole("button", { name: "🔥" }).click();
  await expect(page.getByRole("button", { name: /🔥 1/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Report or block" }).click();
  await expect(
    page.getByRole("button", { name: "Report message", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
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
