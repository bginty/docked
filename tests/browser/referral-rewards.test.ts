import { expect, test } from "@playwright/test";
import path from "node:path";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

for (const mode of ["manual open", "manual closed", "automatic"] as const) {
  const automatic = mode === "automatic";
  const entriesOpen = mode !== "manual closed";
  test(`free spin recovers the same pack: ${mode}`, async ({
    page,
  }) => {
    const memberFixture = "tests/fixtures/community-demo.tsx";
    const script = await bundleCommunityFixture(memberFixture, {
      [path.resolve(memberFixture)]: `
      import { createRoot } from "react-dom/client";
      import { ReferralPanelView } from "@/components/referral-panel-view";
      createRoot(document.getElementById("root")).render(<ReferralPanelView sport="afl" />);
    `,
    });
    const id = "6af18985-edbe-40a2-aff3-a7cce5d2f3cb";
    const weights = [5, 3, 1];
    let awarded = false;
    let sends = 0;
    await page.route("https://fixture.invalid/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/fantasy/profile")
        return route.fulfill({
          contentType: "text/html",
          body: `<meta name="viewport" content="width=device-width, initial-scale=1"><main id="root"></main><script>${script.replaceAll("</script", "<\\/script")}</script>`,
        });
      if (path !== "/api/member/referral-rewards")
        return route.fulfill({ status: 404, body: "" });
      const content = route.request().postDataJSON();
      if (content.action === "panel")
        return route.fulfill({
          json:
            !entriesOpen && awarded
              ? { enabled: false }
              : {
                  enabled: true,
                  code: entriesOpen ? "2EEF22CFEA053678" : null,
                  campaignVersion: entriesOpen ? "fixture-published-v1" : null,
                  available: awarded ? 0 : 1,
                  automatic,
                  next: awarded ? null : { id, weights, ...(automatic ? {sport:"nfl"} : {}) },
                  weights,
                },
        });
      expect(content).toEqual(automatic ? {action:"reveal",spin:id} : { action: "spin", spin: id, sport: "afl" });
      sends++;
      awarded = true;
      if (sends === 1) return route.abort("connectionreset");
      return route.fulfill({
        json: {
          id: "awarded-pack",
          sport: automatic ? "nfl" : "afl",
          count: 3,
          type: "STANDARD",
          slot: 3,
        },
      });
    });
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto("https://fixture.invalid/fantasy/profile");
    if (entriesOpen) {
      await expect(page.getByText("2EEF22CFEA053678")).toBeVisible();
    } else {
      await expect(
        page.getByRole("button", { name: "Copy invite link" }),
      ).toHaveCount(0);
      await expect(
        page.getByText(/collect your earned referral packs/),
      ).toBeVisible();
    }
    await expect(
      page.getByText(/1 card · 5 in 9.*3 cards · 3 in 9.*9 cards · 1 in 9/),
    ).toBeVisible();
    await expect(page.locator("[aria-hidden=true] span")).toHaveText([
      "1",
      "3",
      "1",
      "3",
      "1",
      "9",
      "1",
      "3",
      "1",
    ]);
    const spin = page.getByRole("button", { name: automatic ? "Reveal awarded pack" : "Use free spin" });
    await spin.click();
    await expect(page.getByRole("status")).toContainText(
      "recover the same result",
    );
    await spin.click();
    if (entriesOpen) {
      await expect(
        page.getByText(automatic ? "You won a 3-card American Football Standard pack." : "You won a 3-card Aussie Rules Standard pack."),
      ).toBeVisible();
      await expect(spin).toBeDisabled();
    } else {
      await expect(page.getByRole("status")).toHaveText(
        "Your 3-card Standard pack is ready.",
      );
      await expect(spin).toHaveCount(0);
    }
    await expect(
      page.getByRole("link", { name: "Open My Packs" }),
    ).toHaveAttribute("href", `/fantasy/cards?tab=packs&sport=${automatic ? "nfl" : "afl"}&packs=mine`);
    expect(sends).toBe(2);
  });
}
