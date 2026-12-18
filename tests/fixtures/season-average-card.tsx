import { createRoot } from "react-dom/client";
import { EnvironmentProvider } from "../../src/components/environment-context";
import { rarityRule } from "../../src/core/card-rarity";
import {
  FlippableCard,
  type ViewerCard,
} from "../../src/components/collectible-viewer";
const sport = new URLSearchParams(location.search).get("sport") ?? "nfl";
const samples = {
  afl: {
    player_id: "339218cb-11f0-4d8b-a7d9-d7bcd04e2a8c",
    name: "Adam Cerra",
    position: "DEF",
    team: "Carlton",
  },
  nrl: {
    player_id: "e3442826-47a2-4a6b-a003-e511b25c643d",
    name: "Isaah Yeo",
    position: "MID",
    team: "Penrith Panthers",
  },
  nfl: {
    player_id: "3fee3bf1-95c6-4ffe-8cc3-ce0460ae51d0",
    name: "Caleb Williams",
    position: "QB",
    team: "CHI",
  },
};
const sample = samples[sport as keyof typeof samples] ?? samples.nfl;
const tier = new URLSearchParams(location.search).get("tier") ?? "LEGENDARY";
const card = {
  id: "display-only",
  edition_id: "display-only",
  ...sample,
  player_id: new URLSearchParams(location.search).has("missing")
    ? "unknown"
    : sample.player_id,
  sport,
  season: "2025",
  tier,
  serial: 1,
  max_supply: rarityRule(tier).lifetimeCap ?? undefined,
  kind: "regular",
  status: "active",
  tradeable: false,
  colour: "#122238",
  shirt: 0,
} as ViewerCard;
createRoot(document.getElementById("root")!).render(
  <EnvironmentProvider
    value={{
      production: false,
      registrationAvailable: false,
      emailAvailable: false,
      invitationAllowed: false,
      policyVersions: null,
      reason: "Isolated preview",
      accountConfigured: true,
      commercialSurface: true,
    }}
  >
    <div className="collectible-viewer">
      <div className="card-detail-art">
        <FlippableCard card={card} />
      </div>
    </div>
  </EnvironmentProvider>,
);
