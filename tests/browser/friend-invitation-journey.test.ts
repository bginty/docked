import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

const entry = "tests/fixtures/community-demo.tsx",
  origin = "https://fixture.invalid";
const styles = Array.from(
  fs
    .readFileSync("src/app/layout.tsx", "utf8")
    .matchAll(/import "\.\/(.*?)\.css"/g),
  (m) => "src/app/" + m[1] + ".css",
).concat([
  "src/components/signup-panel.css",
  "src/components/friend-invite.css",
]);
const screenshotDir = process.env.REFERRAL_SCREENSHOTS;
let script: string;
test.beforeAll(async () => {
  script = await bundleCommunityFixture(entry, {
    [path.resolve(entry)]: `
    import {createRoot} from "react-dom/client";
    import {FriendInvite} from "@/components/friend-invite";
    import {AppAuthForm} from "@/components/app-auth-forms";
    import {WelcomeSignupPanel} from "@/components/signup-panel";
    import {FantasyLogo} from "@/components/fantasy-brand";
    import {AppShell} from "@/components/app-shell";
    import {EnvironmentProvider} from "@/components/environment-context";
    const q=new URLSearchParams(location.search);
    const signup=location.pathname==="/app/signup", staff=q.has("staff"), email=q.has("invite");
    window.demoPath=location.pathname;
    createRoot(document.getElementById("root")).render(<EnvironmentProvider value={{production:true,loungeAvailable:true,publicCustomer:true,accountConfigured:true,emailAvailable:true,registrationAvailable:true,commercialSurface:true}}>
      {signup?<section className="app-auth-surface" data-customer-ui=""><header className="app-auth-brand"><FantasyLogo/></header><div className="app-auth-content"><WelcomeSignupPanel><AppAuthForm mode="signup" friendPacks referralCode={email?"RIVER_BIRD-2026":q.get("ref")??""} referralToken={email?q.get("invite"):undefined} referralSport="nrl"/></WelcomeSignupPanel></div></section>
      :<AppShell authenticated><FriendInvite dashboard={{reason:staff?"staff":"eligible",code:staff?null:"RIVER_BIRD-2026",sent:0,pending:0,earned:0}} sport="nrl"/></AppShell>}
    </EnvironmentProvider>);`,
  });
});
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(origin + "/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/workspace-wallet")
      return route.fulfill({
        json: {
          state: {
            member: "test-member",
            environment: "commercial",
            wallet: { spendable: 0 },
            unopened: 0,
            openedPacks: 0,
            packs: [],
            swaps: [],
          },
        },
      });
    if (url.pathname === "/api/referrals/validate")
      return route.fulfill({
        json: {
          valid: route.request().postDataJSON().code === "RIVER_BIRD-2026",
        },
      });
    if (url.pathname === "/api/referrals/invitations")
      return route.fulfill({
        json:
          route.request().method() === "POST"
            ? { ticket: "fixture-ticket" }
            : { status: "sent", sent: 1, pending: 1 },
      });
    if (url.pathname === "/api/auth")
      return route.fulfill({
        json: { ok: true, redirect: "/app/check-email?type=verification" },
      });
    if (url.pathname.startsWith("/styles/")) {
      const file = styles[Number(url.pathname.slice(8))];
      return route.fulfill({ path: file, contentType: "text/css" });
    }
    if (url.pathname === "/fixture.js")
      return route.fulfill({
        body: script,
        contentType: "application/javascript",
      });
    if (
      url.pathname.startsWith("/brand/") ||
      url.pathname.startsWith("/fonts/") ||
      url.pathname.startsWith("/assets/")
    ) {
      const asset = path.resolve("public", "." + url.pathname);
      return asset.startsWith(path.resolve("public") + path.sep) &&
        fs.existsSync(asset)
        ? route.fulfill({ path: asset })
        : route.fulfill({ status: 404 });
    }
    return route.fulfill({
      contentType: "text/html",
      body:
        '<!doctype html><html data-appearance="' +
        (url.searchParams.get("theme") === "dark" ? "dark" : "light") +
        '"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        styles
          .map((_, i) => '<link rel="stylesheet" href="/styles/' + i + '">')
          .join("") +
        '<body><div id="root"></div><script src="/fixture.js"></script></body></html>',
    });
  });
});
test("device referral share is optional, scoped to the selected sport and cancellable", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  let posts = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/api/referrals/")) posts++;
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", {
      value: async (data: ShareData) => {
        document.documentElement.dataset.shared = JSON.stringify(data);
        throw new DOMException("Dismissed", "AbortError");
      },
    });
  });
  await page.goto(origin + "/profile/referrals?theme=dark&secret=ignore");
  await page.getByLabel("Suggested sport").selectOption("afl");
  const action = page.getByRole("button", { name: "Share referral link", exact: true });
  await expect(action).toBeVisible();
  await expect(page.locator("html")).not.toHaveAttribute("data-shared");
  await action.click();
  const share = JSON.parse((await page.locator("html").getAttribute("data-shared"))!);
  const link = new URL(share.url);
  expect(link.pathname).toBe("/app/signup");
  expect(Object.fromEntries(link.searchParams)).toEqual({
    ref: "RIVER_BIRD-2026", campaign: "friend-standard-nine", sport: "afl",
  });
  expect(share.text).toContain("Aussie Rules");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByText(/Sharing unavailable/)).toHaveCount(0);
  expect(posts).toBe(0);
});
for (const theme of ["light", "dark"])
  test(
    "referral page " +
      theme +
      " shows two packs, share controls and email receipt",
    async ({ page, context }) => {
      await context.grantPermissions(["clipboard-read", "clipboard-write"], {
        origin,
      });
      await page.goto(origin + "/profile/referrals?theme=" + theme);
      const arts = page.locator(".friend-packs img");
      await expect(arts).toHaveCount(2);
      await expect
        .poll(() =>
          arts.first().evaluate((img: HTMLImageElement) => img.naturalWidth),
        )
        .toBeGreaterThan(0);
      await expect(
        page.getByRole("heading", { name: "Refer a friend" }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      if (screenshotDir) {
        fs.mkdirSync(screenshotDir, { recursive: true });
        // Keep the fixed navigation at the bottom of a full-page review image.
        const height = await page.evaluate(
          () => document.documentElement.scrollHeight,
        );
        await page.setViewportSize({ width: 390, height });
        await page.screenshot({
          path: path.join(screenshotDir, "referral-" + theme + ".png"),
          fullPage: true,
        });
        await page.setViewportSize({ width: 390, height: 844 });
      }
      await page
        .getByRole("button", { name: "Copy Code", exact: true })
        .click();
      await expect(
        page.getByText("Code copied.", { exact: true }),
      ).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
        "RIVER_BIRD-2026",
      );
      await page.getByRole("button", { name: "Copy Referral Link" }).click();
      await expect(
        page.getByText("Referral link copied.", { exact: true }),
      ).toBeVisible();
      const copied = new URL(
        await page.evaluate(() => navigator.clipboard.readText()),
      );
      expect(copied.searchParams.get("ref")).toBe("RIVER_BIRD-2026");
      expect(copied.searchParams.get("sport")).toBe("nrl");
      await page.getByLabel("Friend’s email").fill("friend@example.test");
      await page.getByRole("checkbox").check();
      await page.getByRole("button", { name: "Send Invitation" }).click();
      await expect(
        page.getByText("Invitation sent.", { exact: true }),
      ).toBeVisible();
      await expect(page.locator("dl div").first().locator("dd")).toHaveText(
        "1",
      );
    },
  );
test("owner sees a staff-specific explanation", async ({ page }) => {
  await page.goto(origin + "/profile/referrals?staff=1");
  await expect(
    page.getByText("Staff accounts are excluded from this promotion."),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "View eligibility" }),
  ).toHaveAttribute("href", "/rewards");
  await expect(
    page.getByRole("button", { name: "Send Invitation" }),
  ).toHaveCount(0);
});
for (const method of ["email", "code", "link"])
  test(
    "signup " + method + " retains attribution through submission",
    async ({ page }) => {
      const token = "a".repeat(64);
      await page.goto(
        origin +
          "/app/signup" +
          (method === "email"
            ? "?invite=" + token
            : method === "link"
              ? "?ref=RIVER_BIRD-2026"
              : ""),
      );
      const code = page.getByLabel("Referral code (optional)");
      if (method === "code") {
        await code.fill("UNAVAILABLE-2026");
        await expect(
          page.getByText("Code unavailable.", { exact: false }),
        ).toBeVisible();
        await code.fill("RIVER_BIRD-2026");
      } else await expect(code).toHaveValue("RIVER_BIRD-2026");
      await expect(
        page.getByText("Referral applied.", { exact: false }),
      ).toBeVisible();
      if (method === "email")
        await expect(code).toHaveAttribute("readonly", "");
      if (method === "link" && screenshotDir)
        await page.screenshot({
          path: path.join(screenshotDir, "signup.png"),
          fullPage: true,
        });
      for (const [name, value] of Object.entries({
        username: "river_guest",
        email: "friend@example.test",
        password: "ExampleWalks!95109",
        confirmPassword: "ExampleWalks!95109",
      }))
        await page.locator('input[name="' + name + '"]').fill(value);
      await page.locator("[name=state]").selectOption("NSW");
      for (const box of await page
        .locator("input[type=checkbox][required]")
        .all())
        await box.check();
      const posted = page.waitForRequest(
        (req) =>
          new URL(req.url()).pathname === "/api/auth" &&
          req.method() === "POST",
      );
      await page.getByRole("button", { name: "Create account" }).click();
      const data = (await posted).postDataJSON();
      expect(data.referralCode).toBe("RIVER_BIRD-2026");
      expect(data.referralSport).toBe("nrl");
      if (method === "email") expect(data.referralToken).toBe(token);
      else expect(data.referralMethod).toBe(method);
    },
  );
