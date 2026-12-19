import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import { expectedProductName, expectedSupportMailto } from "./expected-brand";

const origin = "https://signup.test";
const styles = [...readFileSync("src/app/layout.tsx", "utf8").matchAll(/import "\.\/([^"]+\.css)"/g)]
  .map(([,file]) => readFileSync(path.join("src/app",file),"utf8"))
  .concat(readFileSync("src/components/signup-panel.css","utf8"), readFileSync("src/components/account-entry.css","utf8")).join("\n");
let script: string;
test.beforeAll(async () => { script = await bundleCommunityFixture("tests/fixtures/signup-journey.tsx"); });
async function mount(page: Page, routeName: string) {
  const posts: Record<string, unknown>[] = [];
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (request.isNavigationRequest()) return route.fulfill({contentType:"text/html", body:
      '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>' +
      styles + '</style></head><body class="fantasy-mode"><main id="root"></main></body></html>'});
    if (request.method() === "POST" && ["/api/auth","/api/auth/phone"].includes(url.pathname)) {
      posts.push(request.postDataJSON());
      return url.pathname.endsWith("/phone")
        ? route.fulfill({json:{retryAfterSeconds:60}})
        : route.fulfill({status:422,json:{error:"Choose a different password. This one is known to be easy to guess or has appeared in a data breach."}});
    }
    if (url.pathname.startsWith("/brand/")) return route.fulfill({path:path.join(process.cwd(),"public",url.pathname)}).catch(() => route.abort());
    return route.abort();
  });
  await page.goto(origin + "/app/" + routeName);
  await page.addScriptTag({content:script});
  return posts;
}

test("registration consent, form errors and responsive layout", async ({page}, info) => {
  await page.setViewportSize({width:390,height:844});
  const posts = await mount(page,"signup");
  await expect(page.getByRole("heading",{name:`Join ${expectedProductName}`,exact:true})).toBeVisible();
  await expect(page.getByRole("link",{name:`Contact ${expectedProductName} support`,exact:true})).toHaveAttribute("href",expectedSupportMailto);
  await expect(page.getByRole("list",{name:"Getting started"})).toContainText("Eligibility");
  await expect(page.getByText(/15 free Core packs/)).toBeVisible();
  const agreements = page.getByRole("checkbox");
  await expect(agreements).toHaveCount(4);
  for (const box of await agreements.all()) await expect(box).not.toBeChecked();
  for (const width of [320,390,768,1366]) {
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const country = await page.getByLabel("Country", { exact: true }).boundingBox();
    const state = await page.getByRole("combobox", { name: "State", exact: true }).boundingBox();
    expect(country && state && country.x + country.width <= state.x && Math.abs(country.y - state.y) < 1, JSON.stringify({width, country, state})).toBe(true);
    await expect(page.getByRole("combobox", { name: "State", exact: true }).locator("option")).toHaveText(["Select", "ACT", "NSW", "NT", "QLD", "SA", "TAS", "VIC", "WA"]);
    expect(await page.locator(".app-auth-check").evaluateAll(labels => labels.every(label => {
      const box = label.querySelector("input")!.getBoundingClientRect();
      const text = label.querySelector("span")!.getBoundingClientRect();
      return box.right <= text.left && box.top < text.bottom && text.top < box.bottom;
    }))).toBe(true);
    if (width === 390 || width === 1366)
      await page.screenshot({path:info.outputPath("signup-" + width + ".png"), fullPage:true});
  }
  await page.getByLabel("Username",{exact:true}).fill("test_member");
  await page.getByLabel("Email",{exact:true}).fill("member@example.invalid");
  await page.getByLabel("Password",{exact:true}).fill("Example123");
  await page.getByLabel("Confirm password",{exact:true}).fill("Example123");
  await page.getByLabel("State").selectOption("NT");
  await page.getByRole("button",{name:"Create account"}).click();
  expect(posts).toHaveLength(0);
  for (const name of ["age","terms","privacy"]) await page.locator('input[name="' + name + '"]').check();
  await page.getByRole("button",{name:"Create account"}).click();
  await expect(page.getByRole("status")).toContainText("Choose a different password");
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({country:"AU",state:"NT",age:true,terms:true,privacy:true,marketing:false});
  await expect(page.getByLabel("Username",{exact:true})).toHaveValue("test_member");
  await page.setViewportSize({width:390,height:844});
  await page.locator(".signup-footer").scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath("signup-warning.png")});
});

test("phone and SMS-code steps retain their controls", async ({page}, info) => {
  await page.setViewportSize({width:390,height:844});
  const posts = await mount(page,"verify-phone");
  await expect(page.getByText("Email verified")).toBeVisible();
  await page.getByText("How we use your mobile number").click();
  await expect(page.locator(".signup-privacy")).toContainText("Message records may remain");
  await page.getByText("How we use your mobile number").click();
  await page.getByRole("textbox",{name:/Australian mobile/}).fill("0491 570 006");
  await page.getByRole("button",{name:"Text me a code"}).click();
  await expect(page.getByLabel("Verification code")).toBeVisible();
  expect(posts).toHaveLength(1);
  await expect(page.getByRole("button",{name:"Text me another code"})).toBeDisabled();
  await page.screenshot({path:info.outputPath("phone-code.png"),fullPage:true});
  await page.getByRole("button",{name:"Change number"}).click();
  await expect(page.getByRole("textbox",{name:/Australian mobile/})).toBeEditable();
  await expect(page.getByLabel("Verification code")).toHaveCount(0);
});
