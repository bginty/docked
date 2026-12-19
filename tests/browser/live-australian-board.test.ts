import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { bundleCommunityFixture } from "../fixtures/bundle-community";

let script: string;
test.beforeAll(async () => {
  const file = resolve("tests/fixtures/australian-rounds.tsx");
  script = await bundleCommunityFixture(file, {
    [file]: `
      import { createRoot } from "react-dom/client";
      import { PublicGameplay } from "../../src/components/public-gameplay";
      import { useState } from "react";
      function TestBoard() {
        const [sport, change] = useState(location.search.slice(1));
        return <><button onClick={() => change("nrl")}>Switch sport</button>
          <PublicGameplay sport={sport} surface="results" /></>;
      }
      createRoot(document.getElementById("root")).render(<TestBoard />);
    `,
  });
});

async function open(page: Page, sport = "afl") {
  await page.clock.install();
  await page.route("https://board.invalid/?*", route => route.fulfill({
    contentType: "text/html", body: '<div id="root"></div>',
  }));
  await page.goto("https://board.invalid/?" + sport);
  await page.addScriptTag({ content: script });
  return page.locator(".au-room");
}

for (const sport of ["afl", "nrl"]) {
  test(sport + " starts with no rounds, then refreshes the selected week, format and season", async ({ page }) => {
    let reads = 0;
    await page.route("**/api/public-gameplay?*", route => {
      reads++;
      const finalised = reads >= 4;
      return route.fulfill({ json: {
        participants: [
          { mode: "SALARY_CAP", handle: "ready" + reads, mine: true, filled: 1 },
          { mode: "CORE_ONLY", handle: "silver" + reads, mine: false, filled: 2 },
        ],
        rounds: reads <= 2 ? [] : [{
          competitionId: "first", season: "2027", week: 1, sport, mode: "CORE_ONLY",
          series: "main", label: "Round one", finalised, visible: true,
          rows: [{ key: "test", name: "Scored " + reads, centipoints: reads * 100,
                   rank: 1, status: finalised ? "final" : "provisional", isMe: true, lineup: null }],
        }],
      } });
    });
    const board = await open(page, sport);
    await expect(board).toContainText("ready1");
    await expect(board.locator("tbody td").last()).toHaveText("—");
    await page.clock.fastForward(30_100);
    await expect(board).toContainText("ready2");
    await board.getByRole("button", { name: "Core", exact: true }).click();
    await expect(board).toContainText("silver2");
    await page.evaluate(() => window.dispatchEvent(new Event("docked-app-resume")));
    await expect(board).toContainText("Scored 3");
    await expect(board).toContainText("Provisional");
    await board.getByRole("button", { name: "Refresh scores" }).click();
    await expect(board).toContainText("Scored 4");
    await expect(board).toContainText("Final");
    await board.getByRole("button", { name: "Season", exact: true }).click();
    await expect(board).toContainText("Scored 4");
    await board.getByRole("button", { name: "Round", exact: true }).click();
    await board.getByLabel("Next round").click();
    await expect(board).toContainText("silver4");
    await page.clock.fastForward(30_100);
    await expect(board).toContainText("silver5");
    await expect(board.getByLabel("Select round")).toHaveValue("2");
    await expect(board.getByRole("link", { name: "Back to my team" })).toHaveAttribute("href", "/fantasy/play?sport=" + sport);
    expect(reads).toBe(5);
  });

  test(sport + " retains latest standings on interruption and clears protected rows on denial", async ({ page }) => {
    let reads = 0;
    await page.route("**/api/public-gameplay?*", route => {
      reads++;
      if (reads === 2) return route.abort();
      if (reads === 4) return route.fulfill({status: 403, json: {}});
      return route.fulfill({json: { rounds: [], participants: [
        {mode: "SALARY_CAP", handle: "member" + reads, mine: true, filled: 1},
      ]}});
    });
    const board = await open(page, sport);
    await expect(board).toContainText("member1");
    await board.getByText("Refresh scores").click();
    await expect(board.getByRole("alert")).toContainText("last available");
    await expect(board).toContainText("member1");
    await board.getByText("Refresh scores").click();
    await expect(board).toContainText("member3");
    await expect(board.getByRole("alert")).toHaveCount(0);
    await board.getByText("Refresh scores").click();
    await expect(board.getByText("Retry")).toBeVisible();
    await expect(board.locator("tbody")).toHaveCount(0);
    expect(reads).toBe(4);
  });
}

test("Switch sport during a slow read without leaking previous standings or polling twice", async ({page}) => {
  let reads = 0;
  let done!: () => void;
  const pending = new Promise<void>(resolve => {done = resolve;});
  await page.route("**/api/public-gameplay?*", async route => {
    reads++;
    const sport = new URL(route.request().url()).searchParams.get("sport");
    if (reads === 2) await pending;
    await route.fulfill({json:{rounds:[], participants:[
      {mode:"SALARY_CAP",handle:sport,mine:true,filled:1},
    ]}});
  });
  const board = await open(page);
  await expect(board).toContainText("@afl");
  await board.getByText("Refresh scores").click();
  await expect.poll(() => reads).toBe(2);
  await page.evaluate(() => window.dispatchEvent(new Event("docked-app-resume")));
  await page.getByText("Switch sport").click();
  await expect(board).toContainText("@nrl");
  done();
  await page.clock.runFor(300);
  await expect(board).not.toContainText("@afl");
  await expect(board).toContainText("@nrl");
  expect(reads).toBe(3);
});
