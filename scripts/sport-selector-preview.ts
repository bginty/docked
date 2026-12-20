// node --conditions=react-server --import tsx scripts/sport-selector-preview.ts [port]
// A single synthetic account shared by the local browsers. No external APIs.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { build } from "esbuild";
import { australian2027Lineup } from "../src/core/approved-australian-rules";
import { customerSports, isCustomerSport, type CustomerSport } from "../src/core/customer-sports";
import { nflSeven } from "../src/core/nfl-seven";
import { marketplaceView, marketQuery } from "../src/core/marketplace";
import { accountSportPreferences, preferenceChanges, preferencePatch } from "../src/server/sport-preferences";
import { marketActors, marketLabels, marketplaceFixture } from "../tests/fixtures/marketplace-state";

const port = Number(process.argv[2] || "4327");
const origin = "http://127.0.0.1:" + port;
const member = marketActors[0].id;
const user = { id: member, user_metadata: {} };
const wallet = { member, environment: "commercial", wallet: { spendable: 0 }, packs: [] };
const teams = {
  afl: ["Richmond", "Collingwood", "Carlton", "North Melbourne"],
  nrl: ["Melbourne Storm", "Brisbane Broncos", "Canberra Raiders", "Penrith Panthers"],
  nfl: ["HOU", "BAL", "DEN", "CHI"],
};
const players = [
  "Patrick Kelly", "Ned Lane", "Adam Ryan", "Harry Smith", "Jye Booth", "Jasper Ward",
  "Connor Orr", "Jake Hart", "Ben West", "Finn Oliver", "Ash Lee", "Nick Watts",
  "Tom Ross", "Sam Fleming", "Marcus Fox", "Joe Knight", "Joe Hale", "Leo Wade",
  "Drew Kent", "Matt Brown", "James Todd", "Max Hunter",
];
function team(sport: CustomerSport, core: boolean) {
  const configuration = sport === "nfl" ? nflSeven : australian2027Lineup(sport);
  const cards = configuration.slots.map((slot, i) => ({
    id: sport + "-" + i, player_id: sport + "-player-" + i, sport,
    name: players[i], position: slot.positions[0], team: teams[sport][i % 4],
    serial: i + 1, tier: core ? "CORE" : ["CORE", "RARE", "ELITE", "ULTRA_RARE"][i % 4],
    status: "active", listed: false, max_supply: 500, tradeable: false, inventory: "collectible",
    acquired_at: "2026-11-01T00:00:00Z", season: "2026", kind: "regular",
  }));
  const selections = configuration.slots.slice(0, sport === "afl" ? 20 : -1)
    .map(({ id }, i) => ({ slot: id, card: cards[i].id }));
  return { configuration, cards, selections, revision: 1 };
}

// Rebuild on page load so the preview reflects source edits without restarting.
async function bundle() {
  const shim = "./tests/fixtures/community-framework-shim.tsx";
  const result = await build({
    entryPoints: ["tests/fixtures/sport-selector-preview.tsx"],
    bundle: true, write: false, platform: "browser", jsx: "automatic",
    alias: { "next/link": shim, "next/navigation": shim },
    loader: { ".css": "empty", ".module.css": "empty" },
    define: {
      "process.env.NODE_ENV": '"production"',
      "process.env.NEXT_PUBLIC_CUSTOMER_BRAND": '"dynasty-deck"',
      "process.env.NEXT_PUBLIC_DOCKED_GRIDIRON_ROUNDS": '"true"',
      "process.env": "{}",
    },
  });
  return result.outputFiles[0].contents;
}
function styles() {
  const imports = readFileSync("src/app/layout.tsx", "utf8").matchAll(/import "\.\/(.+\.css)"/g);
  return [
    ...Array.from(imports, ([, file]) => "src/app/" + file),
    "src/components/lineup-guide.css", "src/components/gridiron-round-room.css",
    "src/app/test-wallet.css", "src/components/member-pack-shop.css",
    "src/components/member-card-grid.css", "src/components/market-clarity.css",
  ].map(file => readFileSync(file, "utf8")).join("\n");
}

const server = createServer(async (req, res) => {
  const json = (value: unknown, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(value));
  };
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'");
  if (req.headers.host !== "127.0.0.1:" + port) return json({}, 403);
  try {
    const { pathname: path, searchParams: params } = new URL(req.url!, origin);
    if (req.method === "POST" && path === "/api/sport-preferences" && req.headers.origin === origin) {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 1024) return json({}, 413);
      }
      const patch = preferencePatch.safeParse(JSON.parse(body));
      if (!patch.success) return json({}, 400);
      const changes = preferenceChanges(user, customerSports, patch.data);
      if (changes.status === 403) return json({}, 403);
      if (changes.status === 200) Object.assign(user.user_metadata, changes.updates);
      return json({ sportPreferences: accountSportPreferences(user, customerSports) }, changes.status);
    }
    if (req.method !== "GET") return json({}, 405);
    if (path === "/favicon.ico") return res.writeHead(204).end();
    if (path === "/sw.js") return res.writeHead(200, { "Content-Type": "text/javascript" }).end("// Synthetic preview, no cache.");
    if (path === "/fixture.js") {
      res.setHeader("Content-Type", "text/javascript");
      return res.end(await bundle());
    }
    if (path === "/fixture.css") {
      res.setHeader("Content-Type", "text/css");
      return res.end(styles());
    }
    if (path === "/api/public-gameplay" && !params.has("sport"))
      return json({ allowed: customerSports, sportPreferences: accountSportPreferences(user, customerSports) });
    const sport = params.get("sport") ?? "nfl";
    if (path.startsWith("/api/")) {
      if (!isCustomerSport(sport)) return json({}, 403);
      if (path === "/api/public-gameplay")
        return json({ state: { sport, competitions: [] }, rounds: [], participants: [] });
      if (path === "/api/gridiron-rounds")
        return json({ serverTime: "2026-12-19T01:00:00Z", week: 16,
          weeks: [{ week: 16, opens: "2026-12-17T01:00:00Z", locks: "2026-12-22T01:00:00Z", rolling: true, final: false }] });
      if (path === "/api/personal-team") return json(team(sport, params.get("mode") === "CORE_ONLY"));
      if (path === "/api/workspace-wallet") return json({ state: wallet });
      if (path === "/api/store/google/commercial")
        return json({ ...wallet, economyEnabled: true, products: [], history: [], next: null,
          packs: customerSports.map((id, i) => ({
            id: marketActors[i].id, sport: id, name: "Standard 9 Pack", type: "STANDARD",
            cardCount: 9, status: "SEALED", purchasedAt: "2026-11-26T00:00:00Z", paidCredits: 0,
          })) });
      if (path === "/api/fantasy/collection") {
        const cards = team(sport, false).cards.slice(0, 12);
        return json({ member, sport, cards, total: cards.length, filtered: cards.length,
          teams: [...new Set(cards.map(c => c.team))], positions: [...new Set(cards.map(c => c.position))],
          counts: {}, revision: "1", changed: false, next: null });
      }
      if (path === "/api/marketplace") {
        const state = marketplaceFixture(Date.now(), marketActors, false, sport);
        return json({ state: marketplaceView(state, member, marketLabels, marketQuery.parse(Object.fromEntries(params))) });
      }
      return json({ state: { enabled: false } });
    }
    if (path === "/") {
      res.writeHead(302, { location: "/fantasy/play?sport=afl" });
      return res.end();
    }
    if (/^\/fantasy\/[\w-]+$/.test(path)) {
      const theme = params.get("appearance") === "light" ? "light" : "dark";
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.end(`<!doctype html><html lang="en" data-appearance="${theme}">
        <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
        <title>Dynasty Deck · Synthetic preview</title><link rel="stylesheet" href="/fixture.css">
        <body class="fantasy-mode" data-brand-preview="dynasty-deck" data-member="${member}">
        <main id="main"></main><script src="/fixture.js"></script></body></html>`);
    }
    const file = resolve("public", "." + path);
    const types: Record<string, string> = { png: "image/png", webp: "image/webp", svg: "image/svg+xml", woff2: "font/woff2", jpg: "image/jpeg" };
    const type = types[path.split(".").at(-1)!];
    if (file.startsWith(resolve("public") + sep) && type) {
      res.setHeader("Content-Type", type);
      return res.end(readFileSync(file));
    }
    return json({}, 404);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return json({}, 404);
    console.error(error);
    return json({}, 500);
  }
});
server.listen(port, "127.0.0.1", () => console.log("Sport preview running at " + origin));
