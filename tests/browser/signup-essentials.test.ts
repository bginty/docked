import { expectedProductName } from "./expected-brand";
import { test, expect, type Page } from "@playwright/test";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

const responseError = "Account setup could not be saved. Please try again.";
const documentHtml =
  '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Isolated account setup</title></head><body><main id="root"></main></body></html>';

async function openSetup(
  page: Page,
  scenario: "complete" | "needs-consent" | "edit",
) {
  const posts: Record<string, unknown>[] = [];
  let reply: (status: number) => void = () => {
    throw Error("No pending setup request");
  };
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== "https://fixture.invalid") return route.abort();
    if (request.isNavigationRequest())
      return route.fulfill({ contentType: "text/html", body: documentHtml });
    if (request.method() !== "POST" || url.pathname !== "/api/member")
      return route.abort();
    posts.push(request.postDataJSON());
    const status = await new Promise<number>((resolve) => {
      reply = resolve;
    });
    return route.fulfill({
      status,
      json: status === 200 ? { ok: true } : { error: responseError },
    });
  });
  await page.goto(
    "https://fixture.invalid/app/onboarding?scenario=" + scenario,
  );
  await page.addScriptTag({
    content: await bundleCommunityFixture(
      "tests/fixtures/signup-essentials.tsx",
    ),
  });
  await expect(page.locator('form[data-api-ready="true"]')).toBeVisible();
  return { posts, respond: (status: number) => reply(status) };
}

test("the optional editor loads saved choices and only saves on its last step", async ({
  page,
}) => {
  const { posts, respond } = await openSetup(page, "edit");
  await expect(
    page.getByRole("checkbox", { name: "Aussie Rules", exact: true }),
  ).toBeChecked();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    page.getByRole("radio", { name: "Both", exact: true }),
  ).toBeChecked();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    page.getByRole("checkbox", { name: "People I follow" }),
  ).toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: "Replies & comments" }),
  ).not.toBeChecked();
  expect(posts).toHaveLength(0);
  await page.getByRole("button", { name: `Enter ${expectedProductName}` }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({
    action: "app_onboarding",
    sports: ["afl"],
    interests: "both",
    followedMembers: true,
    replies: false,
  });
  expect(posts[0].savePreferences).not.toBe(false);
  respond(200);
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as Window & { demoNavigation?: string }).demoNavigation,
      ),
    )
    .toBe("/fantasy/play");
});

test("completed public signup enters Play directly and never submits preference or consent changes", async ({
  page,
}) => {
  const { posts, respond } = await openSetup(page, "complete");
  const enter = page.getByRole("button", { name: `Enter ${expectedProductName}`, exact: true });
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /skip|continue/i }),
  ).toHaveCount(0);
  expect(posts).toHaveLength(0);
  await enter.click();
  await expect.poll(() => posts.length).toBe(1);
  await expect(page.getByRole("button", { name: "Saving…" })).toBeDisabled();
  expect(posts[0]).toMatchObject({
    action: "app_onboarding",
    savePreferences: false,
  });
  for (const key of [
    "username",
    "age",
    "terms",
    "privacy",
    "marketing",
    "role",
    "user_id",
  ])
    expect(posts[0]).not.toHaveProperty(key);
  respond(200);
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as Window & { demoNavigation?: string }).demoNavigation,
      ),
    )
    .toBe("/fantasy/play");
  expect(posts).toHaveLength(1);
});

test("missing public account essentials require explicit consent and retry preserves the inputs", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const { posts, respond } = await openSetup(page, "needs-consent");
  const enter = page.getByRole("button", { name: `Enter ${expectedProductName}`, exact: true });
  const username = page.getByRole("textbox", { name: "Public username" });
  const country = page.getByRole("textbox", { name: "Country" });
  const region = page.getByRole("textbox", { name: "State" });
  const agreements = page.getByRole("checkbox");
  await expect(agreements).toHaveCount(3);
  for (const box of await agreements.all()) await expect(box).not.toBeChecked();
  await expect(
    page.getByRole("link", { name: "Terms", exact: true }),
  ).toHaveAttribute("href", "/commercial-policy");
  await expect(
    page.getByRole("link", { name: "Privacy Policy", exact: true }),
  ).toHaveAttribute("href", "/privacy");
  await username.fill("fresh_member");
  await country.fill("AU");
  await region.fill("NSW");
  await enter.click();
  expect(posts).toHaveLength(0);
  for (const box of await agreements.all()) await box.check();
  await enter.click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({
    username: "fresh_member",
    country: "AU",
    state: "NSW",
    age: true,
    terms: true,
    privacy: true,
    savePreferences: false,
  });
  respond(503);
  await expect(page.getByRole("status")).toContainText(responseError);
  await expect(username).toHaveValue("fresh_member");
  for (const box of await agreements.all()) await expect(box).toBeChecked();
  await enter.click();
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1]).toEqual(posts[0]);
  respond(200);
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as Window & { demoNavigation?: string }).demoNavigation,
      ),
    )
    .toBe("/fantasy/play");
});
