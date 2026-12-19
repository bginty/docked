import { test, expect } from "@playwright/test";
import { revealPhase } from "../fixtures/pack-browser";

test("the compositor turns forward once and backgrounding completes only the active card", async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 740 });
  await page.route("**/*", (route) =>
    new URL(route.request().url()).hostname === "127.0.0.1"
      ? route.continue()
      : route.abort(),
  );
  const base =
    process.env.DOCKED_LOCAL_VISUAL_ORIGIN ?? "http://127.0.0.1:3023";
  await page.goto(base + "/preview/rarity-frames?cinema=legacy");
  await page.getByRole("button", { name: "Preview six-card reveal" }).click();
  const phase = page.locator(revealPhase);
  // Sample the actual CSS animation when it begins. Several round trips to
  // the browser can outlast the entire flip on a busy test machine.
  await page.evaluate(() => {
    document.addEventListener("animationstart", function observe(event) {
      const element = event.target;
      if (event.animationName !== "docked-reveal-flip" ||
          !(element instanceof HTMLElement) ||
          !element.matches(".pack-reveal-object")) return;
      document.removeEventListener("animationstart", observe);
      const host = element.closest("[data-pack-reveal-phase]")!;
      const animation = element.getAnimations().find(a =>
        a instanceof CSSAnimation && a.animationName === event.animationName,
      )!;
      const duration = Number(animation.effect!.getComputedTiming().duration);
      animation.pause();
      const samples = [0, 0.15, 0.35, 0.5, 0.75, 1].map((fraction) => {
        animation.currentTime = duration * fraction;
        return new DOMMatrixReadOnly(getComputedStyle(element).transform).m11;
      });
      Reflect.set(window, "measuredTurn", {
        samples,
        phase: host.getAttribute("data-pack-reveal-phase"),
        fronts: host.querySelectorAll(".fantasy-card").length,
      });
      animation.finish();
    });
  });
  await page.getByRole("button", { name: "Reveal card" }).click();
  await page.waitForFunction(() => Reflect.has(window, "measuredTurn"));
  const { samples, phase: during, fronts } = await page.evaluate(() =>
    Reflect.get(window, "measuredTurn") as {
      samples: number[]; phase: string; fronts: number;
    },
  );
  expect(during).toBe("flipping");
  expect(fronts).toBe(0);
  expect(samples[0]).toBeCloseTo(1, 4);
  expect(samples.at(-1)).toBeCloseTo(-1, 4);
  for (let i = 1; i < samples.length; i++) {
    expect(samples[i]).toBeLessThanOrEqual(samples[i - 1]);
  }
  await expect(phase).toHaveAttribute("data-pack-reveal-phase", "revealed");
  await expect(phase.locator(".fantasy-card")).toBeVisible();
  await page.getByRole("button", { name: "Next Card \u2192" }).click();
  await expect(phase).toHaveAttribute("data-reveal-index", "1");
  await page
    .getByRole("button", { name: "Reveal card" })
    .click();
  await expect(phase).toHaveAttribute("data-pack-reveal-phase", "rarity");
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect(phase).toHaveAttribute("data-pack-reveal-phase", "revealed");
  await expect(phase).toHaveAttribute("data-reveal-index", "1");
  await expect(phase.locator(".fantasy-card")).toBeVisible();
  await page.getByRole("button", { name: "Reveal All" }).click();
  await expect(page.locator(".pack-summary li")).toHaveCount(6);
});
