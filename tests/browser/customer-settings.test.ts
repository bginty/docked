import { expectedProductName } from "./expected-brand";
import { expect, test } from "@playwright/test";
import path from "node:path";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

test("account controls stay discoverable and deletion requires an explicit confirmation", async ({
  page,
}) => {
  test.slow();
  const script = await bundleCommunityFixture(
    "tests/fixtures/customer-settings.tsx",
    {
      [require.resolve("next/headers")]:
        "export async function cookies(){ return { get(){ return undefined; } }; }",
      [path.resolve("src/components/native-open-preference.tsx")]:
        "export function NativeOpenPreference(){ return null; }",
      [path.resolve("src/server/auth.ts")]:
        "export async function identity(){ return { user: { id: 'local-member' } }; }",
      [path.resolve("src/server/config.ts")]:
        "export function config(){ return { database: true, auth: true }; }",
    },
  );
  const submissions: unknown[] = [];
  await page.route("https://fixture.invalid/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/api/member" && route.request().method() === "POST") {
      submissions.push(route.request().postDataJSON());
      return route.fulfill({ json: { error: "Local confirmation received" } });
    }
    if (pathname === "/fixture.js")
      return route.fulfill({ contentType: "text/javascript", body: script });
    if (["/dashboard", "/dashboard/delete", "/help"].includes(pathname)) {
      return route.fulfill({
        contentType: "text/html",
        body: '<meta name="viewport" content="width=device-width,initial-scale=1"><div id="fixture-root"></div><script src="/fixture.js"></script>',
      });
    }
    return route.fulfill({ status: 404, body: "" });
  });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("https://fixture.invalid/dashboard");
  await expect(
    page.getByRole("link", { name: "Export account data" }),
  ).toHaveAttribute("href", "/api/member");
  await expect(
    page.getByRole("link", { name: "Multi-factor authentication" }),
  ).toHaveAttribute("href", "/mfa");
  await expect(
    page.getByRole("button", { name: "Log out all devices" }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Type DELETE to confirm" }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Help & Support" }).click();
  await expect(
    page.getByRole("heading", { name: "Refund Requests" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: `Email ${expectedProductName} about a refund` }),
  ).toHaveAttribute("href", "/refund-help");
  await expect(
    page.getByRole("link", { name: "Google Play refunds" }),
  ).toHaveAttribute("href", /support\.google\.com\/googleplay/);
  await page.goBack();
  await page.getByRole("link", { name: "Delete account", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Delete account" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Back to account settings" }).click();
  expect(submissions).toEqual([]);
  await page.getByRole("link", { name: "Delete account", exact: true }).click();
  await page.getByLabel("Type DELETE to confirm").fill("DELETE");
  await page.getByRole("button", { name: "Delete my account" }).click();
  await expect(page.getByText("Local confirmation received")).toBeVisible();
  expect(submissions).toEqual([{ action: "delete", confirm: "DELETE" }]);
});
