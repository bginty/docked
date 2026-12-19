import { expect, test } from "@playwright/test";
import path from "node:path";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

test("Profile places Refer a friend first in Quick links below Add Credits", async ({ page }) => {
  const entry = "tests/fixtures/community-demo.tsx";
  const script = await bundleCommunityFixture(entry, { [path.resolve(entry)]: `
    import { createRoot } from "react-dom/client";
    import { ProfileOverview } from "@/components/profile-overview";
    import { EnvironmentProvider } from "@/components/environment-context";
    createRoot(document.getElementById("root")).render(<EnvironmentProvider value={{commercialSurface:true,publicCustomer:true}}>
      <ProfileOverview friendPacks data={{user_id:"fixture", team_name:"River Birds", members:[]}} />
    </EnvironmentProvider>);
  ` });
  await page.setViewportSize({width:360,height:780});
  await page.route("https://fixture.invalid/**", route =>
    route.fulfill(new URL(route.request().url()).pathname === "/fantasy/profile"
      ? {contentType:"text/html",body:'<main id="root"></main>'} : {json:{}}));
  await page.goto("https://fixture.invalid/fantasy/profile");
  await page.addScriptTag({content:script});
  const add = page.getByRole("link",{name:"Add Credits",exact:true});
  const invite = page.getByRole("link",{name:"Refer a friend",exact:true});
  await expect(invite).toHaveAttribute("href","/profile/referrals?sport=nfl");
  await expect(page.getByRole("navigation", {name:"Quick links"}).getByRole("link").first()).toHaveAccessibleName("Refer a friend");
  await expect(add).toHaveAttribute("href", "/fantasy/test-wallet#add-credits");
  const first=await add.boundingBox(), second=await invite.boundingBox();
  expect(second!.y).toBeGreaterThanOrEqual(first!.y+first!.height);
});

test("a copied invite preselects the code and sport and signup submits the fixed award", async ({ page, context }) => {
  const origin = "https://fixture.invalid";
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await page.setViewportSize({ width: 360, height: 780 });
  const entry = "tests/fixtures/community-demo.tsx";
  const script = await bundleCommunityFixture(entry, { [path.resolve(entry)]: `
    import { createRoot } from "react-dom/client";
    import { FriendInvite } from "@/components/friend-invite";
    import { AppAuthForm } from "@/components/app-auth-forms";
    import { EnvironmentProvider } from "@/components/environment-context";
    const q = new URLSearchParams(location.search);
    createRoot(document.getElementById("root")).render(location.pathname === "/profile/referrals"
      ? <FriendInvite dashboard={{code:"RIVER_BIRD-2026",reason:"eligible",sent:0,pending:0,earned:0}} sport="nrl" />
      : <EnvironmentProvider value={{ publicCustomer:true, accountConfigured:true, registrationAvailable:true, emailAvailable:true }}>
          <AppAuthForm mode="signup" friendPacks referralCode={q.get("ref") ?? ""} referralSport={q.get("sport") ?? "afl"} />
        </EnvironmentProvider>);
  ` });
  await page.route(origin+"/**", route => route.fulfill({ contentType: "text/html", body: '<main id="root"></main>' }));
  await page.goto(origin+"/profile/referrals");
  await page.addScriptTag({content:script});
  await page.getByRole("button",{name:"Copy Referral Link"}).click();
  await expect(page.getByText("Referral link copied.")).toBeVisible();
  const link = new URL(await page.evaluate(() => navigator.clipboard.readText()));
  expect(link.origin).toBe(origin);
  expect(link.searchParams.get("campaign")).toBe("friend-standard-nine");
  await page.goto(link.href);
  await page.addScriptTag({content:script});
  const code = page.getByLabel("Referral code (optional)");
  await expect(code).toHaveValue("RIVER_BIRD-2026");
  const sport = page.locator('select[name="referralSport"]');
  await expect(sport).toHaveValue("nrl");
  await code.fill("");
  await expect(sport).toHaveCount(0);
  await code.fill("river_bird-2026");
  await sport.selectOption("nfl");
  for (const [field,value] of Object.entries({email:"friend@example.invalid", username:"river_guest", password:"ExampleWalks!95109", confirmPassword:"ExampleWalks!95109"}))
    await page.locator('input[name="'+field+'"]').fill(value);
  await page.locator('[name=state]').selectOption("NSW");
  for (const box of await page.locator('input[type=checkbox][required]').all()) await box.check();
  const sent = page.waitForRequest(req => new URL(req.url()).pathname === "/api/auth" && req.method() === "POST");
  await page.route(origin+"/api/auth", route => route.fulfill({json:{ok:true,redirect:"/app/check-email"}}));
  await page.getByRole("button",{name:"Create account"}).click();
  expect((await sent).postDataJSON()).toMatchObject({ referralCode:"river_bird-2026", referralSport:"nfl", referralCampaign:"friend-standard-nine" });
});
