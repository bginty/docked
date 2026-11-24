import { expect, test } from "@playwright/test";
import { previewPackReceipt } from "../../src/components/pack-opening-preview";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

for (const delayedRetry of [false, true])
  test(
    delayedRetry
      ? "a delayed claim response opens the original pack while displaying the newer cooldown"
      : "a Core claim opens its nine saved cards even if history refresh misses the pack",
    async ({ page }) => {
      const member = "00000000-0000-4000-8000-000000000003";
      const id = "00000000-0000-4000-8000-000000000009";
      const opened = previewPackReceipt("afl");
      const cards = opened.cards
        .slice(0, 9)
        .map((c) => ({ ...c, tier: "CORE", name: "Fixture Core " + c.name }));
      const pack = {
        id,
        name: "Weekly Core 9 Pack",
        sport: "afl",
        type: "CORE",
        cardCount: 9,
        status: "SEALED",
        paidCredits: 0,
        product: "weekly-core-9",
      };
      let claimed = false;
      let lookups = 0;
      let opens = 0;
      const script = await bundleCommunityFixture(
        "tests/fixtures/commercial-purchase-recovery.tsx",
      );
      await page.addInitScript(
        (v) => Object.assign(window, { fixtureMember: v }),
        member,
      );
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        if (u.pathname === "/api/rewards/weekly") {
          if (route.request().method() === "POST") {
            expect(route.request().postDataJSON()).toEqual({
              expectedMember: member,
              sport: "afl",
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
              nextAt: claimed
                ? new Date(Date.now() + 168 * 3600000).toISOString()
                : null,
              canClaim: !claimed,
              serverTime: new Date().toISOString(),
              packId: claimed
                ? delayedRetry
                  ? "00000000-0000-4000-8000-000000000019"
                  : id
                : null,
              sport: claimed ? (delayedRetry ? "nrl" : "afl") : null,
              opened: opens > 0,
              ...(route.request().method() === "POST"
                ? { claimedPack: { id, sport: "afl", opened: false } }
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
        if (u.pathname !== "/fantasy/cards")
          return route.fulfill({ status: 404, body: "" });
        return route.fulfill({
          contentType: "text/html",
          body: `<main id="fixture-root"></main><script>${script.replaceAll("</script", "<\\/script")}</script>`,
        });
      });
      await page.goto(
        "https://fixture.invalid/fantasy/cards?tab=packs&sport=afl",
      );
      await page.getByRole("button", { name: "Claim weekly pack" }).click();
      if (delayedRetry) {
        await expect(page.getByText(/Claimed for NRL/)).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Claim weekly pack" }),
        ).toHaveCount(0);
      }
      await page
        .getByRole("button", {
          name: delayedRetry ? "Open saved AFL pack" : "Open weekly pack",
        })
        .click();
      await page
        .getByRole("button", { name: "Open pack", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Reveal All", exact: true })
        .click();
      await expect(page.locator(".pack-review-card")).toHaveCount(9);
      await expect(
        page.getByText(cards[0].name, { exact: true }).first(),
      ).toBeVisible();
      expect(lookups).toBe(1);
      expect(opens).toBe(1);
    },
  );
