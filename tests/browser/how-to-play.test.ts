import { test, expect } from "@playwright/test";
import {
  customerSportNames,
  customerSports,
} from "../../src/core/customer-sports";

for (const width of [320, 412, 1366]) {
  test(`public guide keeps the selected sport and readable steps at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 915 });
    await page.goto("/how-to-play");
    const nav = page.getByRole("navigation", { name: "Choose a sport" });
    for (const sport of customerSports) {
      const name = customerSportNames[sport];
      await nav.getByRole("link", { name, exact: true }).click();
      await expect(
        nav.getByRole("link", { name, exact: true }),
      ).toHaveAttribute("aria-current", "page");
      await expect(page.locator(".guide-hero p")).toHaveText(name);
      await expect(page.locator(".guide-steps > li")).toHaveCount(6);
      await expect(
        page.getByRole("link", { name: "Scoring rules" }),
      ).toHaveAttribute("href", `/fantasy/scoring/how-it-works?sport=${sport}`);
      const incomplete = page
        .locator(".guide-faq details")
        .filter({ hasText: "What if my team is incomplete?" });
      await incomplete.locator("summary").click();
      await expect(incomplete.locator("p")).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      if (sport === "afl")
        await page.screenshot({
          path: info.outputPath(`footy-guide-${width}.png`),
          fullPage: true,
          style: "nextjs-portal { display: none !important; }",
        });
      await incomplete.locator("summary").click();
    }
  });
}
