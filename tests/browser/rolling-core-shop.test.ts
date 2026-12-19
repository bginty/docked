import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { previewPackReceipt } from "../../src/components/pack-opening-preview";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

for (const scenario of [
  "paused",
  "saved while paused",
  "paused at tap",
  "rejected",
  "lost response",
] as const) {
  test(`daily pack feedback: ${scenario}`, async ({ page }) => {
    const member = "00000000-0000-4000-8000-000000000003";
    const id = "00000000-0000-4000-8000-000000000009";
    const script = await bundleCommunityFixture(
      "tests/fixtures/commercial-purchase-recovery.tsx",
    );
    let posts = 0;
    let readsAfterPost = 0;
    await page.addInitScript(
      (id) => Object.assign(window, { fixtureMember: id }),
      member,
    );
    await page.route("**/*", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/rewards/core") {
        if (route.request().method() === "POST") {
          posts++;
          if (scenario === "lost response") return route.abort();
          if (scenario === "paused at tap")
            return route.fulfill({
              status: 503,
              json: { code: "ISSUANCE_PAUSED" },
            });
          return route.fulfill({
            status: 429,
            json: { error: "Try again shortly." },
          });
        }
        if (posts) readsAfterPost++;
        const paused =
          scenario === "paused" ||
          scenario === "saved while paused" ||
          (scenario === "paused at tap" && posts > 0);
        const saved =
          scenario === "saved while paused" ||
          (scenario === "lost response" && posts > 0);
        return route.fulfill({
          json: {
            member,
            enabled: true,
            issuancePaused: paused,
            canClaim: !saved && !paused,
            packId: saved ? id : null,
            opened: false,
            sport: saved ? "afl" : null,
            serverTime: new Date().toISOString(),
            nextAt: saved
              ? new Date(Date.now() + 86400000).toISOString()
              : null,
          },
        });
      }
      if (path === "/api/store/google/commercial")
        return route.fulfill({
          json: {
            member,
            environment: "commercial",
            economyEnabled: true,
            wallet: { spendable: 0 },
            products: [],
            packs: [],
            history: [],
            next: null,
          },
        });
      if (path.startsWith("/api/")) return route.fulfill({ json: {} });
      if (path !== "/fantasy/cards")
        return route.fulfill({ status: 404, body: "" });
      return route.fulfill({
        contentType: "text/html",
        body: `<main id="fixture-root"></main><script>${script.replaceAll("</script", "<\\/script")}</script>`,
      });
    });
    await page.goto(
      "https://fixture.invalid/fantasy/cards?tab=packs&sport=afl",
    );
    const reward = page.getByRole("region", { name: "Daily Core pack" });
    const claim = reward.getByRole("button", { name: "Claim free daily pack" });
    if (
      scenario === "paused at tap" ||
      scenario === "rejected" ||
      scenario === "lost response"
    ) {
      await claim.click();
      await expect.poll(() => readsAfterPost).toBeGreaterThan(0);
    }
    if (scenario === "rejected") {
      await expect(reward).toContainText("Try again shortly.");
      await expect(claim).toBeEnabled();
    } else if (scenario === "lost response") {
      await expect(reward).toContainText("Your free Aussie Rules pack is claimed!");
      await expect(
        reward.getByRole("button", { name: "Open claimed pack" }),
      ).toBeVisible();
      await expect(reward).not.toContainText("Checking whether");
    } else {
      await expect(reward).toContainText(
        "Daily pack claims are temporarily paused.",
      );
      await expect(claim).toHaveCount(0);
      await expect(reward).not.toContainText("pack is claimed");
      await expect(
        reward.getByRole("button", { name: "Open claimed pack" }),
      ).toHaveCount(scenario === "saved while paused" ? 1 : 0);
    }
    expect(posts).toBe(
      scenario === "paused" || scenario === "saved while paused" ? 0 : 1,
    );
  });
}

for (const [sport, sportName, delayedRetry] of [
  ["afl", "Aussie Rules", false], ["nrl", "Rugby League", false], ["nfl", "American Football", false], ["afl", "Aussie Rules", true],
] as const)
  test(
    delayedRetry
      ? "a delayed claim response opens the original pack while displaying the newer cooldown"
      : `a ${sportName} Core claim opens its three saved cards even if history refresh misses the pack`,
    async ({ page }, testInfo) => {
      const member = "00000000-0000-4000-8000-000000000003";
      const id = "00000000-0000-4000-8000-000000000009";
      const opened = previewPackReceipt(sport);
      const cards = opened.cards
        .slice(0, 3)
        .map((c) => ({ ...c, tier: "CORE", name: "Fixture Core " + c.name }));
      const pack = {
        id,
        name: "Daily Core Pack",
        sport,
        type: "CORE",
        cardCount: 3,
        status: "SEALED",
        paidCredits: 0,
        product: "daily-core-3",
      };
      let claimed = false;
      let lookups = 0;
      let opens = 0;
      const script = await bundleCommunityFixture(
        "tests/fixtures/commercial-purchase-recovery.tsx",
      );
      const styles = [
        ...readFileSync("src/app/layout.tsx", "utf8").matchAll(
          /import "\.\/(.+\.css)"/g,
        ),
      ]
        .map(([, file]) => readFileSync("src/app/" + file, "utf8"))
        .join("\n");
      const nextAt = new Date(Date.now() + 24 * 3600000).toISOString();
      const artwork = "/brand/docked/packs/daily-core/";
      await page.addInitScript(
        (v) => Object.assign(window, { fixtureMember: v }),
        member,
      );
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        if (u.pathname === "/api/rewards/core") {
          expect(u.searchParams.get("sport")).toBe(sport);
          if (route.request().method() === "POST") {
            expect(route.request().postDataJSON()).toEqual({
              expectedMember: member,
              sport,
              previous: null,
            });
            expect(claimed).toBe(false);
            claimed = true;
          }
          return route.fulfill({
            json: {
              enabled: true,
              member,
              previous: null,
              nextAt: claimed ? nextAt : null,
              canClaim: !claimed,
              serverTime: new Date().toISOString(),
              packId: claimed
                ? delayedRetry
                  ? "00000000-0000-4000-8000-000000000019"
                  : id
                : null,
              sport,
              opened: opens > 0,
              ...(route.request().method() === "POST"
                ? { claimedPack: { id, sport, opened: false } }
                : {}),
            },
          });
        }
        if (u.pathname === "/api/store/google/commercial") {
          if (route.request().method() === "POST") {
            expect(u.searchParams.get("action")).toBe("open");
            expect(route.request().postDataJSON()).toEqual({
              id,
              expectedMember: member,
            });
            opens++;
            return route.fulfill({
              json: { ...opened, id, name: pack.name, cards },
            });
          }
          const requested = u.searchParams.get("packId");
          if (requested) {
            expect(requested).toBe(id);
            lookups++;
          }
          return route.fulfill({
            json: {
              member,
              environment: "commercial",
              economyEnabled: true,
              wallet: { spendable: 0 },
              products: [],
              history: [],
              next: null,
              packs: requested && claimed ? [pack] : [],
            },
          });
        }
        if (u.pathname.startsWith("/api/")) return route.fulfill({ json: {} });
        if (
          u.pathname === "/brand/dynasty-deck/nameplate.svg" ||
          ["core-foil.webp", "stadium.webp"].some(
            (file) => u.pathname === artwork + file,
          )
        )
          return route.fulfill({ path: "public" + u.pathname });
        if (u.pathname === "/styles.css")
          return route.fulfill({ contentType: "text/css", body: styles });
        if (u.pathname !== "/fantasy/cards")
          return route.fulfill({ status: 404, body: "" });
        return route.fulfill({
          contentType: "text/html",
          body: `<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/styles.css"><body class="fantasy-mode" style="padding:12px"><main id="fixture-root"></main><script>${script.replaceAll("</script", "<\\/script")}</script>`,
        });
      });
      await page.goto(
        "https://fixture.invalid/fantasy/cards?tab=packs&sport=" + sport,
      );
      const reward = page.getByRole("region", { name: "Daily Core pack" });
      await expect(reward).toContainText(`Three free ${sportName} Core cards.`);
      await expect(reward.locator("time")).toHaveCount(0);
      for (const width of [320, 360, 412, 1024]) {
        await page.setViewportSize({ width, height: 840 });
        const heading = await reward
          .locator(".daily-core-heading")
          .boundingBox();
        const pack = await reward.locator(".daily-core-wrapper").boundingBox();
        expect(heading!.x + heading!.width).toBeLessThanOrEqual(pack!.x);
        expect(
          await reward.evaluate((el) => el.scrollWidth <= el.clientWidth),
        ).toBe(true);
      }
      await page.setViewportSize({ width: 412, height: 840 });
      if (!delayedRetry)
        await reward.screenshot({ path: testInfo.outputPath("ready-412.png") });
      await reward.getByRole("button", { name: "Claim free daily pack" }).click();
      await expect(reward.locator("time")).toHaveAttribute("datetime", nextAt);
      await expect(reward).toContainText(
        `Your free ${sportName} pack is claimed!`,
      );
      const variant = `[data-foil-variant="CORE:${sport}:3"]`;
      await expect(reward.locator(variant)).toHaveText("3 cards");
      await expect(reward.locator(variant + " img")).toHaveAttribute(
        "alt", new RegExp(sportName + " · 3 Core cards$"),
      );
      const art = await reward.locator(variant + " img").getAttribute("src");
      expect(art).toBe(artwork + "core-foil.webp");
      if (!delayedRetry)
        await reward.screenshot({
          path: testInfo.outputPath("claimed-412.png"),
        });
      if (delayedRetry) {
        await expect(
          page.getByRole("button", { name: "Claim free daily pack" }),
        ).toHaveCount(0);
      }
      await page
        .getByRole("button", {
          name: delayedRetry ? "Open saved Aussie Rules pack" : "Open claimed pack",
        })
        .click();
      await expect(page.locator(".branded-seal " + variant + " img")).toHaveAttribute("src", art!);
      if (!delayedRetry) {
        await page.locator(".branded-seal " + variant).screenshot({
          path: testInfo.outputPath("core-open.png"),
        });
      }
      await page
        .getByRole("button", { name: "Open pack", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Reveal All", exact: true })
        .click();
      await expect(page.locator(".pack-review-card")).toHaveCount(3);
      await expect(
        page.getByText(cards[0].name, { exact: true }).first(),
      ).toBeVisible();
      expect(lookups).toBe(1);
      expect(opens).toBe(1);
      if (!delayedRetry) {
        await page.goto(
          "https://fixture.invalid/fantasy/cards?tab=packs&sport=" + sport,
        );
        await expect(
          reward.getByRole("button", { name: "Replay – same cards" }),
        ).toBeVisible();
        await expect(
          reward.getByRole("button", { name: "Claim free daily pack" }),
        ).toHaveCount(0);
        await reward.screenshot({ path: testInfo.outputPath("saved-412.png") });
      }
    },
  );

test("an unissued starter recovers automatically across all sports with the daily pack still available", async ({ page }) => {
  const member = "00000000-0000-4000-8000-000000000003";
  const script = await bundleCommunityFixture("tests/fixtures/commercial-purchase-recovery.tsx");
  const packs = ["afl", "nfl", "nrl"].flatMap((sport, index) => [1, 2, 3, 4, 5].map(i => ({
    id: "00000000-0000-4000-8000-0000000000" + index + i, name: "Starter Core 9 Pack",
    sport, type: "CORE", cardCount: 9, status: "SEALED", paidCredits: 0, product: "starter-core-9",
  })));
  let claims = 0;
  await page.addInitScript(id => Object.assign(window, { fixtureMember: id }), member);
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/rewards/core") {
      if (route.request().method() === "POST") {
        expect(url.searchParams.get("sport")).toBe("afl");
        expect(route.request().postDataJSON()).toEqual({ expectedMember: member, sport: "afl", kind: "starter" });
        claims++;
        return route.fulfill({json:{member,sport:"afl",allSports:true}});
      }
      return route.fulfill({json:{member,enabled:true,starterAvailable:!claims,canClaim:true,packId:null}});
    }
    if (url.pathname === "/api/store/google/commercial") {
      return route.fulfill({json:{member,environment:"commercial",economyEnabled:true,
        wallet:{spendable:0},products:[],history:[],next:null,packs:claims ? packs : []}});
    }
    if (url.pathname === "/fantasy/cards") {
      return route.fulfill({contentType:"text/html",
        body:'<main id="fixture-root"></main><script>'+script.replaceAll("</script","<\\/script")+'</script>'});
    }
    return route.fulfill({status:404,body:""});
  });
  await page.goto("https://fixture.invalid/fantasy/cards?tab=packs&sport=afl");
  await expect(page.getByText("15 free packs are in My Packs. Open 5 in each sport.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Open my free packs (5)" })).toBeEnabled();
  await expect(page.getByRole("combobox",{name:"Starter sport"})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Claim free daily pack"})).toBeEnabled();
  await page.getByRole("link",{name:"Open My Packs"}).click();
  await expect(page).toHaveURL(/sport=afl&packs=mine/);
  for (const sport of ["afl","nfl","nrl"]) {
    await page.goto("https://fixture.invalid/fantasy/cards?tab=packs&sport=" + sport + "&packs=mine");
    await expect(page.locator('.sealed-pack-tile [data-foil-variant="CORE:' + sport + ':9"]')).toHaveCount(5);
    await expect(page.locator(".sealed-pack-tile .foil-core-count").first()).toHaveText("9 cards");
    await expect(page.locator(".pack-library-count")).toContainText("Unopened (5) · 5 free starters");
  }
  await page.getByRole("button",{name:"Free & paid packs",exact:true}).click();
  await expect(page.getByRole("button",{name:"Claim free daily pack"})).toBeEnabled();
  await expect(page.getByRole("combobox",{name:"Starter sport"})).toHaveCount(0);
  expect(claims).toBe(1);
});
