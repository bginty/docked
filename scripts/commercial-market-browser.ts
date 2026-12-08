import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { bundleCommunityFixture } from "../tests/fixtures/bundle-community";
import { CommercialMarketView } from "../src/server/commercial-market-view";
import { CommercialMemberView } from "../src/server/commercial-member-view";
import type { CommercialMarketLedger } from "../src/server/commercial-market-ledger";
import { sellerQuote, commercialSaleFeePolicy } from "../src/core/credits-policy";
import type { Sql } from "postgres";
import { readConversations, writeConversation } from "../src/server/market-conversation";
import { conversationInput } from "../src/core/market-conversation";
import { loungePushCopy, nativeReplyHref } from "../src/core/lounge-native-push";
import { tradeAlertLink } from "../src/core/trade-alert-link";
/** Only disposable native PostgreSQL and loopback HTTP. No hosted auth bypass. */
export async function commercialMarketBrowser(
  ledger: CommercialMarketLedger,
  seller: string,
  buyer: string,
  access: (member: string) => Parameters<CommercialMarketLedger["command"]>[2],
  version: string,
  listing: string,
  swapTargetCard: string,
  coreOnly = false,
  privateOnly = false,
  limitedCard?: string,
) {
  assert.equal(ledger.environment, "acceptance");
  assert.equal(
    new URL(process.env.AUSTRALIAN_SALARY_TEST_DB!).hostname,
    "127.0.0.1",
  );
  const script = await bundleCommunityFixture(
    "tests/fixtures/commercial-member.tsx",
  );
  const css =
    [
      ...readFileSync("src/app/layout.tsx", "utf8").matchAll(
        /import "\.\/([^"\n]+\.css)"/g,
      ),
    ]
      .map((m) => readFileSync("src/app/" + m[1], "utf8"))
      .join("\n") +
    "\n" +
    readFileSync("src/app/test-wallet.css", "utf8");
  let origin = "";
  const timings: number[] = [];
  const server = createServer(async (req, res) => {
    const u = new URL(req.url!, "http://127.0.0.1");
    const json = (value: unknown) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(value));
    };
    try {
      const member = req.headers["x-isolated-member"];
      assert(member === seller || member === buyer);
      if (u.pathname === "/app/open-trade") {
        const dest = tradeAlertLink(u.searchParams.get("offerRoom"), u.searchParams.get("focus"), "market");
        assert(dest);
        res.writeHead(303, {Location:dest});
        return res.end();
      }
      if (u.pathname === "/local-identity") return json({ member });
      if (u.pathname === "/api/locker-room/push" && ["market-offer","market-chat"].includes(u.searchParams.get("topic") ?? ""))
        return json({ available: false, publicKey: null });
      if (u.pathname === "/api/sports-beta")
        return json({ allowed: ["afl", "nrl"] });
      if (u.pathname === "/api/fantasy/collection") {
        const view = new CommercialMemberView(ledger, member, async () => {
          await ledger.sql.begin((raw) =>
            access(member).actor(raw as unknown as Sql),
          );
        });
        return json(await view.collection(Object.fromEntries(u.searchParams)));
      }
      if (u.pathname === "/api/workspace-wallet")
        return json({
          state: await new CommercialMemberView(ledger, member, async () => {
            await ledger.sql.begin((raw) =>
              access(member).actor(raw as unknown as Sql),
            );
          }).summary(),
        });
      if (u.pathname === "/api/marketplace/quote")
        return json(sellerQuote(Number(u.searchParams.get("price")), commercialSaleFeePolicy));
      if (u.pathname === "/api/marketplace") {
        const start = performance.now();
        let result = null;
        if (req.method === "POST") {
          assert.equal(req.headers.origin, origin);
          const chunks: Buffer[] = [];
          let n = 0;
          for await (const chunk of req) {
            n += chunk.length;
            assert(n <= 8192);
            chunks.push(chunk);
          }
          result = await ledger.command(
            member,
            JSON.parse(Buffer.concat(chunks).toString()),
            {...access(member),privateOffers:privateOnly},
          );
        } else assert.equal(req.method, "GET");
        const state = await new CommercialMarketView(
          ledger,
          member,
          access(member).actor,
          { terms: version, privacy: version },
          true,
        ).read(Object.fromEntries(u.searchParams));
        timings.push(Math.round(performance.now() - start));
        return json({ state, result });
      }
      if (process.env.DOCKED_MARKET_CONVERSATIONS === "true" && u.pathname === "/api/marketplace/conversations") {
        const result = await ledger.sql.begin(async (raw) => {
          const tx = raw as unknown as Sql;
          await access(member).actor(tx);
          if (req.method === "GET")
            return readConversations(
              tx,
              member,
              { terms: version, privacy: version },
              u.searchParams.get("room") ?? undefined,
              u.searchParams.get("before") ?? undefined,
              u.searchParams.get("focus") ?? undefined,
            );
          assert.equal(req.method, "POST");
          assert.equal(req.headers.origin, origin);
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c);
          return writeConversation(
            tx,
            member,
            ledger.environment,
            conversationInput.parse(
              JSON.parse(Buffer.concat(chunks).toString()),
            ),
            access(member).party,
          );
        });
        return json({ member, result });
      }
      if (u.pathname === "/fixture.js") {
        res.setHeader("Content-Type", "text/javascript");
        return res.end(script);
      }
      if (u.pathname === "/fixture.css") {
        res.setHeader("Content-Type", "text/css");
        return res.end(css);
      }
      if (/^\/(brand|images|fonts)\//.test(u.pathname)) {
        const file = resolve("public", "." + u.pathname);
        assert(file.startsWith(resolve("public") + sep));
        res.setHeader(
          "Content-Type",
          file.endsWith(".svg")
            ? "image/svg+xml"
            : file.endsWith(".webp")
              ? "image/webp"
              : file.endsWith(".woff2")
                ? "font/woff2"
                : "image/png",
        );
        return res.end(readFileSync(file));
      }
      if (u.pathname.startsWith("/api/")) {
        res.statusCode = 403;
        return json({ error: "Isolated fixture endpoint unavailable" });
      }
      res.setHeader("Content-Type", "text/html");
      res.end(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body class="fantasy-mode"><div id="fixture-root"></div><script src="/fixture.js"></script></body></html>',
      );
    } catch (e) {
      res.statusCode = 400;
      json({
        error: e instanceof Error ? e.message : "Isolated operation refused",
        outcome: "rejected",
      });
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = "http://127.0.0.1:" + (server.address() as { port: number }).port;
  const output =
    process.env.DOCKED_MARKET_BROWSER_REPORT_DIR ??
    "docs/qa/v31-revenue-launch-20261113";
  mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({ channel: "msedge" });
  const errors: string[] = [];
  try {
    const sellerPage = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
      extraHTTPHeaders: { "x-isolated-member": seller },
      reducedMotion: "reduce",
    });
    const buyerPage = await browser.newPage({
      viewport: { width: 390, height: 844 },
      extraHTTPHeaders: { "x-isolated-member": buyer },
      reducedMotion: "reduce",
    });
    for (const page of [sellerPage, buyerPage]) {
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/*", (route) =>
        new URL(route.request().url()).origin === origin
          ? route.continue()
          : route.abort(),
      );
    }
    if (privateOnly) {
      await buyerPage.goto(origin + "/fantasy/market?sport=nfl");
      const listings = buyerPage.locator(".market-results");
      await expect(listings).toHaveAttribute("data-layout","list");
      const favourite = listings.getByRole("button", {name:/^Favourite /}).first();
      await favourite.click();
      await buyerPage.reload();
      await expect(favourite).toHaveAttribute("aria-pressed","true");
      await buyerPage.getByRole("combobox",{name:"Sort",exact:true}).selectOption("best-value");
      await expect(buyerPage.getByText(/Highest season average per 100/)).toBeVisible();
      await expect(listings.locator("article").first()).toBeVisible();
      await buyerPage.getByRole("button", {name:"Clear filters"}).click();
      await expect(listings.locator("article").first()).toBeVisible();
      for (const width of [320, 360, 390, 1440]) {
        await buyerPage.setViewportSize({width,height:844});
        await buyerPage.evaluate(() => scrollTo(0,0));
        assert(await buyerPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (width >= 390) await buyerPage.screenshot({path:output + "/market-list-" + width + ".png"});
      }
      await buyerPage.setViewportSize({width:390,height:844});
      await buyerPage.getByRole("button",{name:"Grid view",exact:true}).click();
      await buyerPage.reload();
      await expect(listings).toHaveAttribute("data-layout","grid");
      await listings.scrollIntoViewIfNeeded();
      await buyerPage.screenshot({path:output + "/market-grid-mobile.png"});
      await buyerPage.getByRole("button",{name:"List view",exact:true}).click();
      await listings.getByRole("button",{name:/^Message seller about /}).first().click();
      await expect(buyerPage.getByRole("dialog")).toBeVisible();
      const starting = (await ledger.wallet(buyer)).balance;
      await buyerPage.goto(
        origin + "/fantasy/market?sport=nfl&listing=" + listing,
      );
      await buyerPage
        .getByRole("dialog").getByRole("button", { name: "Make a lower offer", exact: true })
        .click();
      const priceField = buyerPage.getByLabel("Your offer in Docked Credits");
      const sendPrice = buyerPage.getByRole("button", { name: "Send price offer" });
      await priceField.fill("0");
      await expect(sendPrice).toBeDisabled();
      await priceField.fill(await priceField.evaluate((field: HTMLInputElement) => String(Number(field.max) + 1)));
      await expect(sendPrice).toBeDisabled();
      await priceField.fill("800");
      await sendPrice.click();
      await expect(
        buyerPage.getByText("Would you accept 800 Docked Credits for this card?", { exact: true }),
      ).toBeVisible();
      assert.equal((await ledger.wallet(buyer)).balance, starting);
      await sellerPage.goto(origin + "/fantasy/market?sport=nfl");
      await sellerPage
        .getByRole("button", { name: "Deals", exact: true })
        .click();
      await expect(sellerPage.getByRole("heading", {name:"Trade chats"})).toBeVisible();
      await expect(sellerPage.locator(".market-thread-link").filter({hasText:"Offered · 800 credits"})).toHaveCount(1);
      await sellerPage
        .locator(".market-thread-link")
        .filter({ hasText: "Offered · 800 credits" })
        .first()
        .click();
      await expect(
        sellerPage.getByText("Would you accept 800 Docked Credits for this card?", { exact: true }),
      ).toBeVisible();
      const [thread] = await ledger.sql`select id from commercial_billing.market_conversations where listing=${listing} and buyer=${buyer}`;
      const [offerMessage] = await ledger.sql`select id from commercial_billing.market_messages where room=${thread.id} and suggested_price=800`;
      const wire = {kind:"market-offer",id:offerMessage.id as string,room:thread.id as string};
      await sellerPage.addScriptTag({path:"tests/fixtures/market-offer-worker-browser.js"});
      const notice = await sellerPage.evaluate(({source,payload}) => (
        window as unknown as {simulateOfferDelivery:(source:string,payload:typeof wire)=>Promise<{title:string;data:{href:string}}[]>}
      ).simulateOfferDelivery(source,payload),{source:readFileSync("public/sw.js","utf8"),payload:wire});
      assert.equal(notice.length,1);
      assert.equal(notice[0].title,loungePushCopy(wire.kind).title);
      assert.equal(notice[0].data.href,nativeReplyHref({...wire,message:wire.id}));
      await sellerPage.goto(origin + notice[0].data.href);
      await expect(sellerPage.locator('.market-chat-note[data-highlighted="true"]')).toContainText("800");
      await expect(sellerPage.getByText("Would you accept 800 Docked Credits for this card?", { exact: true })).toBeVisible();
      await sellerPage.getByRole("button", {name:"Decline proposed price"}).click();
      await expect(sellerPage.getByText("I decline the 800-credit offer.",{exact:true})).toBeVisible();
      await buyerPage.goto(origin + notice[0].data.href);
      await expect(buyerPage.getByText("I decline the 800-credit offer.",{exact:true})).toBeVisible();
      assert.equal((await ledger.wallet(buyer)).balance, starting);
      await buyerPage.getByRole("button", {name:"Suggest a lower price"}).click();
      await priceField.fill("850");
      await sendPrice.click();
      await expect(buyerPage.getByText("Would you accept 850 Docked Credits for this card?",{exact:true})).toBeVisible();
      await sellerPage.reload();
      await sellerPage
        .getByRole("button", {name:"Review or counter offer"})
        .click();
      await expect(sellerPage.getByLabel("Private price in credits")).toHaveValue("850");
      await sellerPage.getByLabel("Private price in credits").fill("800");
      await sellerPage
        .getByRole("button", { name: "Confirm private price" })
        .click();
      await expect(
        sellerPage.getByText("800 credits · private offer", { exact: true }),
      ).toBeVisible();
      await buyerPage.bringToFront();
      await buyerPage
        .getByRole("button", { name: "Review private purchase" })
        .click({ timeout: 45000 });
      await expect(
        buyerPage.getByText("You pay 800 Docked Credits."),
      ).toBeVisible();
      await expect(
        buyerPage.getByRole("button", {
          name: "Confirm purchase",
          exact: true,
        }),
      ).toBeEnabled();
      assert.equal((await ledger.wallet(buyer)).balance, starting);
      await buyerPage.screenshot({
        path: output + "/private-purchase-review.png",
      });
      await buyerPage
        .getByRole("button", { name: "Confirm purchase", exact: true })
        .click();
      await expect(
        buyerPage.getByRole("button", {
          name: "Continue Browsing",
          exact: true,
        }),
      ).toBeVisible();
      assert.equal((await ledger.wallet(buyer)).balance, starting - 800);
      assert.deepEqual(errors, []);
      return;
    }
    if (coreOnly) {
      await sellerPage.goto(origin + "/fantasy/cards?sport=nfl");
      await sellerPage.locator(`[data-card-id="${swapTargetCard}"]`).getByRole("button").click();
      await expect(sellerPage.getByRole("button",{name:"Sell card",exact:true})).toHaveCount(0);
      await sellerPage.getByRole("button",{name:"List for swaps",exact:true}).click();
      await expect(sellerPage.getByLabel("Your asking price")).toHaveCount(0);
      const [submission] = await Promise.all([
        sellerPage.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/marketplace"),
        sellerPage.getByRole("button",{name:"Confirm swap-only listing"}).click(),
      ]);
      assert.equal(submission.status(), 200);
      await expect(sellerPage.getByText("Card listed for swaps. You can manage it in Market → My Listings.")).toBeVisible();
      const [posted] = await ledger.sql`select id from commercial_billing.listings where card=${swapTargetCard} and price=0 and state='OPEN'`;
      assert.ok(posted?.id);
      await buyerPage.goto(origin + "/fantasy/market?sport=nfl&listing="+posted.id);
      await expect(buyerPage.getByRole("button",{name:"Review purchase"})).toHaveCount(0);
      await buyerPage.getByText("Offer a card swap",{exact:true}).click();
      const choices = buyerPage.getByRole("group", { name: "Choose the card you give" });
      const nextPage = choices.getByRole("button", { name: "Next" });
      await nextPage.click();
      await expect(choices.getByText("Page 2")).toBeVisible();
      await expect(choices.locator(".swap-card-option").first()).toBeVisible();
      await choices.getByRole("button", {name: "Previous"}).click();
      const tile = choices.locator(`button[data-card-id="${listing}"]`);
      while (!(await tile.count()) && await choices.getByRole("button", {name:"Next"}).isEnabled({timeout:1000}).catch(() => false)) {
        await Promise.all([
          buyerPage.waitForResponse(r => new URL(r.url()).searchParams.has("swapPage")),
          choices.getByRole("button", {name:"Next"}).click(),
        ]);
        await expect(choices.locator(".swap-card-grid")).toHaveAttribute("aria-busy","false");
      }
      await expect(tile.locator("[data-card-design]")).toBeVisible();
      await tile.click();
      await expect(tile).toHaveAttribute("aria-pressed","true");
      await tile.scrollIntoViewIfNeeded();
      assert(await buyerPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await buyerPage.screenshot({path: output + "/visual-swap-picker-mobile.png"});
      // Start the actual offer from the owned Core copy, as a member does on their phone.
      await buyerPage.goto(origin + "/fantasy/cards?sport=nfl");
      await buyerPage.locator(`[data-card-id="${listing}"]`).getByRole("button").click();
      await buyerPage.getByRole("button", {name:"Offer this card in a swap"}).click();
      const picker = buyerPage.getByRole("dialog", {name:"Choose a card to receive"});
      const send = picker.getByRole("button", {name:"Send swap offer"});
      await expect(send).toBeDisabled();
      const target = picker.locator(`button[data-card-id="${swapTargetCard}"]`);
      await expect(target.locator("[data-card-design]")).toBeVisible();
      await target.click();
      await expect(target).toHaveAttribute("aria-pressed","true");
      await expect(picker.getByText(/The other member must accept/)).toBeVisible();
      const [beforeSend] = await ledger.sql`select count(*)::int n from commercial_billing.card_swaps where offered=${listing} and requested=${swapTargetCard} and state='OPEN'`;
      assert.equal(beforeSend.n, 0);
      assert(await buyerPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await buyerPage.screenshot({path: output + "/collection-swap-picker-mobile.png"});
      await send.click();
      await expect(buyerPage.getByRole("heading",{name:"Swap offer sent"})).toBeVisible();
      await expect(buyerPage.getByRole("link",{name:"View outgoing offer"})).toHaveAttribute("href",/tab=swaps/);
      await buyerPage.goto(origin + "/fantasy/cards?sport=nfl");
      await buyerPage.locator(`[data-card-id="${listing}"]`).getByRole("button").click();
      await expect(buyerPage.getByRole("link",{name:"View outgoing offer"})).toBeVisible();
      await expect(buyerPage.getByRole("button",{name:"List for swaps"})).toHaveCount(0);
      await expect(buyerPage.getByRole("button",{name:"Accept this exchange"})).toHaveCount(0);
      const [pending] = await ledger.sql`select id from commercial_billing.card_swaps where offered=${listing} and requested=${swapTargetCard} and state='OPEN'`;
      assert.ok(pending);
      const owners = async () => ledger.sql`select id,owner_id from commercial_billing.cards where id in (${listing},${swapTargetCard})`;
      const original = await owners();
      assert.equal(original.find(c => c.id === listing)?.owner_id,buyer);
      assert.equal(original.find(c => c.id === swapTargetCard)?.owner_id,seller);
      await sellerPage.goto(origin + "/fantasy/market?tab=swaps&sport=nfl");
      const incoming=sellerPage.getByRole("article").filter({hasText:"Incoming · OPEN"});
      await expect(incoming.locator(".swap-review-pair [data-card-design]")).toHaveCount(2);
      await incoming.getByRole("button",{name:"Accept this exchange"}).click();
      await sellerPage.locator("details").filter({hasText:"swap:" + pending.id}).getByText("Receipt",{exact:true}).click();
      await expect(sellerPage.getByText("Receipt · swap:" + pending.id, { exact: true })).toBeVisible();
      const settled = await owners();
      assert.equal(settled.find(c => c.id === listing)?.owner_id,seller);
      assert.equal(settled.find(c => c.id === swapTargetCard)?.owner_id,buyer);
      if (limitedCard) {
        await sellerPage.goto(origin + "/fantasy/cards?sport=nfl");
        await sellerPage.locator(`[data-card-id="${limitedCard}"]`).getByRole("button").click();
        await expect(sellerPage.getByRole("button", {name:"Sell card", exact:true})).toBeVisible();
        await sellerPage.getByRole("button", {name:"List for swaps", exact:true}).click();
        await expect(sellerPage.getByLabel("Your asking price")).toHaveCount(0);
        await sellerPage.getByRole("button", {name:"Confirm swap-only listing"}).click();
        await expect(sellerPage.getByRole("link", {name:"My Listings", exact:true})).toBeVisible();
        const [postedLimited] = await ledger.sql`select id from commercial_billing.listings where card=${limitedCard} and state='OPEN' and price=0`;
        assert.ok(postedLimited);
        await buyerPage.goto(origin + "/fantasy/market?sport=nfl&listing=" + postedLimited.id);
        const detail = buyerPage.getByRole("dialog");
        await expect(detail.getByText("Swap only", {exact:true})).toBeVisible();
        await expect(detail.getByRole("button", {name:"Review purchase"})).toHaveCount(0);
      }
      assert.deepEqual(errors,[]);
      writeFileSync(output + "/core-swap-browser.json", JSON.stringify({members: 2, widths: [390,1440], listingPrice: 0, posted: true, accepted: true, browserErrors: errors.length, environment: ledger.environment}));
      return;
    }
    await sellerPage.goto(origin + "/fantasy/market?tab=listings&sport=nfl");
    await expect(
      sellerPage.getByRole("heading", { name: "My Listings", exact: true }),
    ).toBeVisible();
    await sellerPage
      .getByRole("button", { name: "Manage listing" })
      .first()
      .click();
    await sellerPage.getByLabel("New asking price").fill("1200");
    await expect(
      sellerPage.getByText("1,140 credits", { exact: true }),
    ).toBeVisible();
    await sellerPage
      .getByRole("button", { name: "Save price", exact: true })
      .click();
    await expect(
      sellerPage.getByRole("heading", { name: "Price saved" }),
    ).toBeVisible();
    const before = (await ledger.wallet(buyer)).balance;
    await buyerPage.goto(
      origin + "/fantasy/market?listing=" + listing + "&sport=nfl",
    );
    await buyerPage
      .getByRole("button", { name: "Review purchase", exact: true })
      .click();
    await expect(
      buyerPage.getByText("You pay 1,200 credits.", { exact: true }),
    ).toBeVisible();
    assert.equal((await ledger.wallet(buyer)).balance, before);
    await buyerPage
      .getByRole("button", { name: "Confirm purchase", exact: true })
      .click();
    await expect(
      buyerPage.getByRole("button", { name: "Continue Browsing", exact: true }),
    ).toBeVisible();
    assert.equal((await ledger.wallet(buyer)).balance, before - 1200);
    // A confirmed purchase must also remove the stale active listing, without
    // waiting for navigation or the ten-second background polling interval.
    await expect(
      buyerPage.getByRole("button", { name: "Buy card", exact: true }),
    ).toHaveCount(0, { timeout: 5000 });
    await buyerPage.screenshot({
      path: output + "/market-purchase-mobile.png",
      fullPage: true,
    });
    await buyerPage
      .getByRole("button", { name: "Continue Browsing", exact: true })
      .click();
    await buyerPage.goto(origin + "/fantasy/market?tab=activity&sport=nfl");
    await expect(buyerPage.locator(".market-activity")).toContainText("1,200");
    await sellerPage.goto(origin + "/fantasy/market?tab=activity&sport=nfl");
    await expect(sellerPage.locator(".market-activity")).toContainText("1,140");
    const cancelled = sellerPage
      .locator(".market-activity article")
      .filter({ hasText: "No credits exchanged" });
    await expect(cancelled).toHaveCount(1);
    await expect(cancelled).not.toContainText("Bought");
    await expect(
      sellerPage.getByText("Balance refresh unavailable", { exact: false }),
    ).toHaveCount(0);
    await sellerPage.screenshot({
      path: output + "/market-sale-desktop.png",
      fullPage: true,
    });
    await sellerPage
      .locator(".market-activity article")
      .filter({ hasText: "1,140" })
      .getByRole("button", { name: "Transaction details" })
      .click();
    await expect(sellerPage.locator(".market-activity > article")).toHaveCount(
      1,
    );
    await expect(sellerPage.locator(".market-activity")).toContainText("1,140");
    assert.equal(await buyerPage.getByText("NBA", { exact: true }).count(), 0);
    await ledger.command(
      seller,
      {
        request: crypto.randomUUID(),
        command: {
          kind: "list",
          card: swapTargetCard,
          price: 350,
          preference: "sell",
        },
      },
      access(seller),
    );
    const [purchased] =
      await ledger.sql`select card from commercial_billing.listings where id=${listing}`;
    await buyerPage.goto(origin + "/fantasy/cards?sport=nfl");
    await buyerPage
      .locator(`[data-card-id="${purchased.card}"]`)
      .getByRole("button")
      .click();
    await buyerPage
      .getByRole("button", { name: "Offer this card in a swap" })
      .click();
    const target = buyerPage.getByRole("dialog", {name:"Choose a card to receive"})
      .locator(`button[data-card-id="${swapTargetCard}"]`);
    await target.click();
    await expect(target).toHaveAttribute("aria-pressed","true");
    const makerBalance = (await ledger.wallet(buyer)).balance;
    await buyerPage.getByRole("button", { name: "Send swap offer" }).click();
    await expect(
      buyerPage.getByRole("heading", { name: "Swap offer sent" }),
    ).toBeVisible();
    assert.equal((await ledger.wallet(buyer)).balance, makerBalance);
    await sellerPage.goto(origin + "/fantasy/market?tab=swaps&sport=nfl");
    const incoming = sellerPage
      .getByRole("article")
      .filter({ hasText: "Incoming · OPEN" });
    await expect(incoming).toContainText(
      "The other member pays 50 credits on completion",
    );
    if (process.env.DOCKED_MARKET_CONVERSATIONS === "true") {
      await incoming.getByRole("button", {name:"Trade chat"}).click();
      await sellerPage.getByRole("dialog").getByRole("textbox", {name:"Message",exact:true}).fill("Can we trade these two copies?");
      await sellerPage.getByRole("button", {name:"Send message",exact:true}).click();
      await expect(sellerPage.getByText("Can we trade these two copies?",{exact:true})).toBeVisible();
      await buyerPage.goto(origin + "/fantasy/market?tab=swaps&sport=nfl");
      await expect(buyerPage.locator(".market-thread-link").filter({hasText:"Can we trade these two copies?"})).toBeVisible();
      await buyerPage.screenshot({path:output + "/deals-inbox-mobile.png"});
      await buyerPage.getByRole("article").filter({hasText:"Outgoing · OPEN"}).getByRole("button",{name:"Trade chat"}).click();
      await expect(buyerPage.getByRole("dialog").getByText("Can we trade these two copies?",{exact:true})).toBeVisible();
      assert.equal(new URL(buyerPage.url()).searchParams.get("offerRoom"),new URL(sellerPage.url()).searchParams.get("offerRoom"));
      for (const [page, device] of [[buyerPage,"mobile"], [sellerPage,"desktop"]] as const) {
        const dialog = page.getByRole("dialog");
        const layout = await dialog.evaluate(el => {
          const message = el.querySelector("textarea")!.getBoundingClientRect();
          const send = el.querySelector('[aria-label="Send message"]')!.getBoundingClientRect();
          return {overflow:el.scrollWidth-el.clientWidth, overlap:message.right-send.left, sendWidth:send.width};
        });
        assert(layout.overflow<=1 && layout.overlap<=0 && layout.sendWidth>=44, JSON.stringify(layout));
        await page.screenshot({path:output + "/deal-chat-" + device + ".png"});
      }
      assert.equal((await ledger.wallet(buyer)).balance, makerBalance);
      await sellerPage.getByRole("button",{name:"Close panel"}).click();
      await expect(sellerPage.locator(".market-thread-link").filter({hasText:"Can we trade these two copies?"})).toBeVisible();
      await sellerPage.screenshot({path:output + "/deals-inbox-desktop.png"});
    }
    await incoming
      .getByRole("button", { name: "Accept this exchange" })
      .click();
    await expect(
      sellerPage.getByRole("heading", { name: "Incoming · COMPLETED" }),
    ).toBeVisible();
    await buyerPage.goto(origin + "/fantasy/market?tab=swaps&sport=nfl");
    const completed = buyerPage
      .getByRole("article")
      .filter({ hasText: "Outgoing · COMPLETED" });
    await expect(completed).toContainText("Receipt · swap:");
    assert.equal((await ledger.wallet(buyer)).balance, makerBalance - 50);
    await buyerPage.screenshot({
      path: output + "/market-swap-mobile.png",
      fullPage: true,
    });
    assert.deepEqual(errors, []);
    const sorted = timings.toSorted((a, b) => a - b);
    const report = {
      at: new Date().toISOString(),
      transport: "loopback fixture",
      database: "native isolated PostgreSQL",
      hostedAuth: false,
      genuineGooglePayment: false,
      syntheticMembers: 2,
      widths: [390, 1440],
      checks: [
        "commercial label",
        "seller fee quote and reprice",
        "buyer reviewed exact changed price",
        "no debit before confirmation",
        "one atomic debit and ownership receipt",
        "mobile purchase celebration",
        "buyer and seller activity",
        "cancellation shown without invented payment",
        "transaction details target exact listing",
        "commercial wallet header loads",
        "buyer proposes a swap on mobile, recipient accepts on desktop, and the maker recovers the receipt with one 50-credit fee",
        "NBA hidden",
        "zero browser runtime errors",
      ],
      requests: timings.length,
      localRequestP95Ms: sorted[Math.floor((sorted.length - 1) * 0.95)],
      productionWrites: 0,
    };
    writeFileSync(
      output + "/market-browser.json",
      JSON.stringify(report, null, 2) + "\n",
    );
  } catch (e) {
    writeFileSync(output + "/browser-errors.json", JSON.stringify(errors));
    // Synthetic loopback only. Preserve both views when an assertion fails.
    for (const [i, context] of browser.contexts().entries()) {
      const page = context.pages()[0];
      if (page)
        writeFileSync(
          output + "/synthetic-failure-" + i + ".txt",
          (await page.locator("body").innerText()).slice(-5000),
        );
    }
    await browser
      .contexts()
      .at(-1)
      ?.pages()
      .at(-1)
      ?.screenshot({
        path: output + "/market-browser-failure.png",
        fullPage: true,
      });
    throw e;
  } finally {
    await browser.close();
    await new Promise<void>((r) => server.close(() => r()));
  }
}
