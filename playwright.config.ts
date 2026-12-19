import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/browser",
  timeout: 60000,
  workers: 1,
  use: {
    baseURL: "http://localhost:3000",
    headless: true,
    channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL || undefined,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  reporter: [
    ["list"],
    ["json", { outputFile: "test-results/browser-results.json" }],
  ],
  webServer: process.env.EXTERNAL_PREVIEW
    ? undefined
    : [
        {
          command: "npm run start",
          url: "http://localhost:3000",
          reuseExistingServer: true,
          timeout: 120000,
        },
        {
          // Five legacy visual specs use this synthetic, loopback-only server.
          // A web build alone cannot serve the authored lineups or card states.
          command: "node --import tsx scripts/marketplace-local.ts --serve --visual",
          url: "http://127.0.0.1:3023/local-identity",
          reuseExistingServer: !process.env.CI,
          timeout: 120000,
        },
      ],
});
