import { build } from "esbuild";
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const styles = ["docked-home", "foil-pack-artwork"].map(file =>
  readFileSync("src/app/" + file + ".css", "utf8"),
).join("\n");

test("sport names fit the homepage tiles and stay off the wrappers at phone and desktop widths", async ({ page }) => {
  const fixture = await build({
    entryPoints: ["tests/fixtures/sport-name-layout.tsx"],
    bundle: true, packages: "external", platform: "node", format: "cjs",
    jsx: "automatic", write: false,
  });
  const markup = execFileSync(process.execPath, ["-"], { input: fixture.outputFiles[0].text, encoding: "utf8" });
  await page.route("**/*", route => route.abort());
  await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0}' +
    styles + "</style>" + markup);
  for (const width of [320, 360, 412, 1280]) {
    await page.setViewportSize({ width, height: 915 });
    const tiles = page.getByRole("list", { name: "Available sports" }).locator("strong");
    await expect(tiles).toHaveText(["Aussie Rules","Rugby League","American Football"]);
    await expect(page.locator(".test-packs .foil-pack-face")).toHaveCount(3);
    await expect(page.locator(".test-packs .foil-sport-name")).toHaveCount(0);
    const clipped = await page.locator(".dh-sports strong").evaluateAll(labels =>
      labels.filter(label => {
        const box = (label.closest("li") ?? label).getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(label);
        return Array.from(range.getClientRects()).some(rect =>
          rect.left < box.left - 1 || rect.right > box.right + 1 || rect.top < box.top - 1 || rect.bottom > box.bottom + 1,
        );
      }).map(label => ({ element: label.tagName, text: label.textContent, className: label.className })),
    );
    expect(clipped, "Clip at " + width + "px").toEqual([]);
  }
});
