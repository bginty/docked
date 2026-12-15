import { bundleCommunityFixture } from "../tests/fixtures/bundle-community";
import { readFileSync } from "node:fs";
import path from "node:path";

export async function dynastyFixture() {
  process.env.NEXT_PUBLIC_DYNASTY_DECK_PREVIEW = "true";
  const { commercialProducts } = await import("../src/core/commercial-billing");
  const code = await bundleCommunityFixture("tests/fixtures/dynasty-deck.tsx", {
    [path.resolve("src/core/commercial-billing.ts")]:
      "export const commercialProducts=" +
      JSON.stringify(
        commercialProducts.map(({ id, credits, audCents }) => ({
          id,
          credits,
          audCents,
        })),
      ) +
      ";",
  });
  const css = [
    ...readFileSync("src/app/layout.tsx", "utf8").matchAll(
      /import "\.\/([^"\n]+\.css)"/g,
    ),
  ]
    .map((m) => "src/app/" + m[1])
    .concat("src/app/docked-home.css", "src/components/signup-panel.css", "src/app/test-wallet.css")
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");
  return { code, css };
}
