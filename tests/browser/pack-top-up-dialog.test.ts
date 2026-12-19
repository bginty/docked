import { expectedCreditName } from "./expected-brand";
import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import path from "node:path";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

test("a short balance opens Play prices; verified credit settlement returns to explicit pack confirmation", async ({
  page,
}) => {
  const member = "00000000-0000-4000-8000-000000000007";
  const product = "docked_credits_700_v1";
  let balance = 0;
  let held = false;
  let inStock = true;
  const commands: string[] = [];
  const billing = `
    let listener;
    export const Capacitor = { isNativePlatform: () => true, getPlatform: () => "android", isPluginAvailable: () => false };
    export function registerPlugin() {
      return {
        capabilities: async () => ({environment:"commercial",enabled:true}),
        products: async () => ({products:[{id:"${product}",name:"700 credits",offers:[{token:"fixture-offer",price:"A$7.00",currency:"AUD",priceMicros:7000000,purchaseOptionId:"buy-au",discount:false}]}]}),
        reconcile: async () => ({purchases:[]}),
        addListener: async (_, fn) => {listener=fn;return {remove:async()=>{}};},
        purchase: async () => {listener({responseCode:0,purchases:[{token:"fixture-token"}]});}
      };
    }
  `;
  const resolve = createRequire(path.resolve("package.json")).resolve;
  const script = await bundleCommunityFixture(
    "tests/fixtures/commercial-purchase-recovery.tsx",
    {
      [resolve("@capacitor/core")]: billing,
    },
  );
  await page.addInitScript(
    (id) => Object.assign(window, { fixtureMember: id }),
    member,
  );
  await page.route("**/*", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === "/api/store/google/commercial") {
      if (route.request().method() === "POST") {
        const action = u.searchParams.get("action") || "receipt";
        commands.push(action);
        expect(route.request().postDataJSON()).toEqual({
          token: "fixture-token",
        });
        balance = 700;
        return route.fulfill({ json: { state: "PURCHASED" } });
      }
      if (!u.searchParams.has("view"))
        return route.fulfill({
          json: {
            member,
            environment: "commercial",
            accountBinding: "a".repeat(64),
            products: [{ id: product, credits: 700, audCents: 700 }],
          },
        });
      return route.fulfill({
        json: {
          member,
          environment: "commercial",
          economyEnabled: true,
          history: [],
          packs: [],
          next: null,
          wallet: { spendable: balance, reviewRequired: held },
          products: [
            {
              id: "afl-standard-9",
              sport: "afl",
              name: "Standard 9",
              tier: "STANDARD",
              cards: 9,
              price: 700,
              positions: [],
              guaranteedSlots: {},
              eligiblePlayers: 18,
              version: "fixture",
              available: inStock,
            },
          ],
        },
      });
    }
    if (u.pathname.startsWith("/api/"))
      return route.fulfill({ status: 404, json: {} });
    if (u.pathname !== "/fantasy/cards")
      return route.fulfill({ status: 404, body: "" });
    return route.fulfill({
      contentType: "text/html",
      body: `<meta name="viewport" content="width=device-width,initial-scale=1"><main id="fixture-root"></main><script>${script.replaceAll("</script", "<\\/script")}</script>`,
    });
  });
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("https://fixture.invalid/fantasy/cards?tab=packs&sport=afl");
  const buy = page.getByRole("button", { name: "Buy Standard 9-card pack" });
  await buy.click();
  const sheet = page.getByRole("dialog", { name: "Add credits for this pack" });
  await expect(sheet).toContainText("need 700 more");
  await expect(sheet).toContainText("Standard 9-card pack");
  await expect(
    sheet.getByRole("button", { name: /^Spend .*credits/i }),
  ).toHaveCount(0);
  expect(commands).toEqual([]);
  await sheet
    .getByRole("button", { name: `700 ${expectedCreditName} $7.00 · Suggested for your pack`, exact: true })
    .click();
  const confirm = page.getByRole("dialog", { name: "Confirm purchase" });
  await expect(confirm.locator("dl")).toContainText("After purchase");
  await expect(
    confirm.getByRole("button", { name: "Spend 700 credits" }),
  ).toBeEnabled();
  await confirm.getByRole("button", { name: "Cancel" }).click();
  expect(commands).toEqual(["receipt"]);
  held = true;
  await page.reload();
  await expect(buy).toBeDisabled();
  held = false;
  inStock = false;
  await page.reload();
  await expect(buy).toBeDisabled();
  expect(commands).toEqual(["receipt"]);
});
