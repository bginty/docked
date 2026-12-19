import { expect, test, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import path from "node:path";
import { bundleCommunityFixture } from "../fixtures/bundle-community";
import { expectedCreditName } from "./expected-brand";

const member = "00000000-0000-4000-8000-000000000250";
const products = [700, 1900, 4900, 9900].map((credits) => ({
  id: `apple-credits-${credits}`,
  name: `${credits} credits`,
  credits,
  currency: "AUD",
  price: "A$" + (credits / 100).toFixed(2),
}));
const capacitor = `
  export const Capacitor = {isNativePlatform:()=>true, getPlatform:()=>"ios", isPluginAvailable:()=>false};
  export function registerPlugin(name) {
    if (name !== "DockedAppleBilling") return {};
    return {
      capabilities:async()=>({enabled:true, member:${JSON.stringify(member)}, environment:"production", accountBinding:"synthetic-member-binding"}),
      products:async()=>({products:${JSON.stringify(products)}}),
      addListener:async(event,callback)=>{
        window.addEventListener("fixture-apple-settled",callback);
        return {remove:async()=>window.removeEventListener("fixture-apple-settled",callback)};
      },
      reconcile:async()=> {
        if (await window.checkAppleReceipt()) window.dispatchEvent(new Event("fixture-apple-settled"));
        return {checked:true};
      },
      purchase:async(input)=>{
        const state = await window.submitApplePurchase(input);
        if (state === "uncertain") throw Error("Native receipt verification unavailable");
        if (state === "verified") window.dispatchEvent(new Event("fixture-apple-settled"));
        return {state};
      }
    };
  }
`;
let bundle: string;
test.beforeAll(async () => {
  bundle = await bundleCommunityFixture(
    "tests/fixtures/commercial-member.tsx",
    {
      [createRequire(path.resolve("package.json")).resolve("@capacitor/core")]:
        capacitor,
    },
  );
});

async function wallet(
  page: Page,
  outcome: "verified" | "cancelled" | "pending" | "uncertain" | "unexpected",
) {
  let launches = 0,
    balance = 375,
    approveOnCheck = false,
    offline = false;
  await page.exposeFunction(
    "submitApplePurchase",
    (input: { productId: string; accountBinding: string }) => {
      expect(input).toEqual({
        productId: products[0].id,
        accountBinding: "synthetic-member-binding",
      });
      launches++;
      if (outcome === "verified") balance += 700;
      return outcome;
    },
  );
  await page.exposeFunction("checkAppleReceipt", () => {
    if (offline) throw Error("Fixture offline");
    if (!approveOnCheck) return false;
    approveOnCheck = false;
    balance += 700;
    return true;
  });
  await page.route("**/*", async (route) => {
    const { pathname, hostname } = new URL(route.request().url());
    if (hostname !== "apple-wallet.test") return route.abort();
    if (pathname === "/local-identity")
      return route.fulfill({ json: { member } });
    const wallet = {
      balance,
      spendable: balance,
      held: 0,
      reviewRequired: false,
    };
    if (pathname === "/api/store/google/commercial") {
      expect(route.request().method()).toBe("GET");
      return route.fulfill({
        json: {
          member,
          wallet,
          history:
            balance === 375
              ? []
              : [
                  {
                    id: "fixture-journal",
                    at: "2026-12-06T00:00:00Z",
                    label: "App Store credit purchase",
                    change: 700,
                  },
                ],
        },
      });
    }
    if (pathname === "/api/sports-beta")
      return route.fulfill({ json: { allowed: ["afl", "nrl"] } });
    if (pathname === "/api/workspace-wallet")
      return route.fulfill({
        json: {
          state: {
            member,
            environment: "commercial",
            wallet,
            packs: [],
            unopened: 0,
            openedPacks: 0,
          },
        },
      });
    if (pathname === "/fixture.js")
      return route.fulfill({ contentType: "text/javascript", body: bundle });
    if (pathname === "/fantasy/test-wallet")
      return route.fulfill({
        contentType: "text/html",
        body: '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="fixture-root"></div><script src="/fixture.js"></script></body></html>',
      });
    return route.fulfill({ status: 404 });
  });
  await page.goto("https://apple-wallet.test/fantasy/test-wallet");
  const buy = page.getByRole("button", {
    name: `700 ${expectedCreditName} $7.00`,
    exact: true,
  });
  await expect(buy).toBeEnabled();
  await buy.evaluate((element: HTMLButtonElement) => {
    element.click();
    element.click();
  });
  return {
    launches: () => launches,
    approve: () => {
      approveOnCheck = true;
    },
    setOffline: (value: boolean) => {
      offline = value;
    },
    buy,
    allOffers: page.locator(".credit-options button"),
    check: page.getByRole("button", { name: "Check purchases", exact: true }),
    balance: page.getByRole("region", { name: "Credits balance" }),
  };
}

test("verified iOS purchase refreshes its balance and history once", async ({
  page,
}) => {
  const flow = await wallet(page, "verified");
  await expect(flow.balance).toContainText("1,075");
  await expect(page.locator("#credit-history")).toContainText("+700");
  await expect(flow.buy).toBeEnabled();
  expect(flow.launches()).toBe(1);
});

test("a cancelled App Store sheet leaves the balance and four existing offers available", async ({
  page,
}) => {
  const flow = await wallet(page, "cancelled");
  await expect(
    page.getByText("Purchase cancelled.", { exact: true }),
  ).toBeVisible();
  await expect(flow.balance).toContainText("375");
  await expect(flow.allOffers).toHaveCount(4);
  for (const offer of await flow.allOffers.all())
    await expect(offer).toBeEnabled();
  expect(flow.launches()).toBe(1);
});

for (const outcome of ["pending", "uncertain", "unexpected"] as const) {
  test(`${outcome} App Store checkout survives a reload and empty reconciliation until settlement`, async ({
    page,
  }) => {
    const flow = await wallet(page, outcome);
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: /awaiting confirmation|verification is pending/i }),
    ).toBeVisible();
    for (const offer of await flow.allOffers.all())
      await expect(offer).toBeDisabled();
    await page.reload();
    await expect(flow.buy).toBeDisabled();
    await flow.check.click();
    await expect(
      page.getByRole("button", {
        name: "Apple cancelled or declined my purchase",
      }),
    ).toBeVisible();
    await expect(flow.buy).toBeDisabled();
    await expect(flow.balance).toContainText("375");
    flow.setOffline(true);
    await flow.check.click();
    await expect(
      page.getByText(/Verification is pending or unavailable/),
    ).toBeVisible();
    await expect(flow.buy).toBeDisabled();
    flow.setOffline(false);
    flow.approve();
    await flow.check.click();
    await expect(flow.balance).toContainText("1,075");
    await expect(page.locator("#credit-history")).toContainText("+700");
    await expect(flow.buy).toBeEnabled();
    expect(flow.launches()).toBe(1);
  });
}

test("explicit recovery for a declined approval opens the options without a charge", async ({
  page,
}) => {
  const flow = await wallet(page, "pending");
  await expect(flow.buy).toBeDisabled();
  const declined = page.getByRole("button", {
    name: "Apple cancelled or declined my purchase",
  });
  await expect(declined).toHaveCount(0);
  await flow.check.click();
  await declined.click();
  await expect(flow.buy).toBeEnabled();
  await expect(flow.balance).toContainText("375");
  expect(flow.launches()).toBe(1);
});
