import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

test("notification load failure offers retry without presenting default preference writes", async ({
  page,
}) => {
  const script = await bundleCommunityFixture(
    "tests/fixtures/notification-error.tsx",
  );
  const css = await readFile("src/app/globals.css", "utf8");
  const requests: string[] = [];
  await page.route("**/*", (route) => {
    requests.push(route.request().method());
    return route.fulfill({
      contentType: "text/html",
      body: '<html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><main id="fixture-root"></main></body></html>',
    });
  });
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto("https://fixture.invalid/notifications");
  await page.addStyleTag({ content: css });
  await page.evaluate(() =>
    window.addEventListener("fixture:router-refresh", () => {
      document.body.dataset.refreshed = "yes";
    }),
  );
  await page.addScriptTag({ content: script });
  await expect(page.getByRole("alert")).toContainText(
    "Notifications unavailable",
  );
  await expect(
    page.getByRole("button", { name: "Save notification preferences" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mark all as read" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Retry notifications" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-refreshed", "yes");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(requests.every((method) => method === "GET")).toBe(true);
});

test("the mobile inbox keeps mentions readable, opens their destination and saves preferences", async ({ page }, testInfo) => {
  const script = await bundleCommunityFixture("tests/fixtures/notification-ready.tsx");
  const layout = await readFile("src/app/layout.tsx", "utf8");
  const files = [...layout.matchAll(/import "\.\/(.+?\.css)";/g)].map((match) => match[1]);
  files.push("notifications/inbox.css");
  const styles = (await Promise.all(files.map((file) => readFile("src/app/" + file, "utf8")))).join("\n");
  const writes: Record<string, unknown>[] = [];
  await page.route("https://fixture.invalid/**", (route) => {
    if (route.request().method() === "POST") {
      writes.push(route.request().postDataJSON());
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({contentType: "text/html", body: '<meta name="viewport" content="width=device-width, initial-scale=1"><main class="community-shell"><div class="app-content"><h1 class="inbox-page-title">Notifications</h1><div id="fixture-root"></div></div></main>'});
  });
  await page.setViewportSize({width: 360, height: 800});
  await page.goto("https://fixture.invalid/notifications");
  await page.addStyleTag({content: styles});
  await page.addScriptTag({content: script});
  const mention = page.getByRole("link", {name: "You were mentioned in the Lounge"});
  await expect(mention).toBeVisible();
  await expect(mention).toHaveCSS("color", "rgb(244, 248, 255)");
  await expect(page.locator(".inbox-item")).toHaveCSS("background-color", "rgb(18, 37, 59)");
  await expect(page.locator("#preferences")).not.toHaveAttribute("open");
  await page.screenshot({path: testInfo.outputPath("inbox-phone.png")});
  await page.getByRole("button", {name: "Mark as read", exact: true}).click();
  await expect(page.getByRole("status")).toContainText("Notification marked read.");
  expect(writes[0]).toEqual({action:"read", id:"10000000-0000-4000-8000-000000000001"});
  await page.getByRole("button", {name:"Mark all as read"}).click();
  await expect(page.getByRole("status")).toContainText("Notifications marked read.");
  expect(writes[1]).toEqual({action:"read"});
  await page.evaluate(() => { location.hash = "preferences"; });
  await expect(page.locator("#preferences")).toHaveAttribute("open");
  await page.getByLabel("Followed member posts").uncheck();
  await page.getByRole("button", {name:"Save notification preferences"}).click();
  await expect(page.locator(".inbox-feedback")).toContainText("preferences saved");
  expect(writes[2]).toMatchObject({action:"preferences", followedMembers:false, social:true});
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({width, height: 800});
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.locator("#preferences summary").click();
  await mention.click();
  await expect(page).toHaveURL(/\/fantasy\/social\?room=main$/);
});
