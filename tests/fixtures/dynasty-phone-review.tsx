import type { ReactNode } from "react";
import { AppIcon, type AppIconName } from "../../src/components/app-icon";
import { FantasyLogo } from "../../src/components/fantasy-brand";
import { PaidLaunchHome } from "../../src/components/paid-launch-home";
import { CollectibleFace } from "../../src/components/collectible-face";
import { FoilPackFace } from "../../src/components/foil-pack-face";
import { finishedFoilPack } from "../../src/core/foil-pack-artwork";
import { rarityRule, type Rarity } from "../../src/core/card-rarity";
import domains from "../../config/dynasty-deck-domains.json";

const tabs: [string, string, AppIconName][] = [
  ["index", "Home", "home"],
  ["cards", "Cards", "cards"],
  ["packs", "Packs", "pack"],
  ["signup", "Sign up", "profile"],
  ["email", "Emails", "mail"],
];
const players: [string, string, Rarity][] = [
  ["Andrew McGrath", "Essendon", "CORE"],
  ["Nick Daicos", "Collingwood", "RARE"],
  ["Marcus Bontempelli", "Western Bulldogs", "ELITE"],
  ["Bailey Smith", "Geelong", "ULTRA_RARE"],
  ["Isaac Heeney", "Sydney", "LEGENDARY"],
  ["Lachie Neale", "Brisbane", "ICON"],
];

function Cards() {
  return (
    <section className="proof-panel">
      <FantasyLogo />
      <h1>Player cards</h1>
      <p>Aussie Rules · All six rarities</p>
      <div className="proof-cards">
        {players.map(([name, team, tier]) => (
          <CollectibleFace
            key={tier}
            showNumber={false}
            card={{
              name,
              team,
              tier,
              serial: 1,
              position: name === "Andrew McGrath" ? "DEF" : "MID",
              sport: "afl",
              max_supply: rarityRule(tier).lifetimeCap ?? undefined,
            }}
          />
        ))}
      </div>
    </section>
  );
}

function Packs() {
  return (
    <section className="proof-panel">
      <FantasyLogo />
      <h1>Card packs</h1>
      <p>Core, Standard and Premium</p>
      {(["afl", "nfl", "nrl"] as const).map((sport, i) => (
        <section key={sport}>
          <h2>{["Aussie Rules", "American Football", "Rugby League"][i]}</h2>
          <div className="proof-packs">
            {["Core", "Standard", "Premium"].map((name) => (
              <FoilPackFace
                key={name}
                sizes="(max-width: 680px) 32vw, 210px"
                asset={finishedFoilPack({
                  name,
                  sport,
                  count: 9,
                  premium: name === "Premium",
                  core: name === "Core",
                })!}
              />
            ))}
          </div>
        </section>
      ))}
    </section>
  );
}

export function Review({ account }: { account: ReactNode }) {
  const tab = location.pathname.slice(1) || "index";
  return (
    <>
      <div className="proof-note">
        <span>{domains.primary}</span>
        <strong>Preview · View only</strong>
      </div>
      {tab === "index" ? (
        <PaidLaunchHome canRegister />
      ) : tab === "cards" ? (
        <Cards />
      ) : tab === "packs" ? (
        <Packs />
      ) : tab === "email" ? (
        <section className="proof-panel">
          <FantasyLogo />
          <h1>Member emails</h1>
          <p>Sample messages with links disabled</p>
          <div id="proof-emails" />
        </section>
      ) : (
        account
      )}
      <nav className="proof-tabs" aria-label="Design preview">
        {tabs.map(([slug, label, icon]) => (
          <a
            key={slug}
            aria-current={slug === tab ? "page" : undefined}
            href={slug === "index" ? "/" : "/" + slug + ".html"}
          >
            <AppIcon name={icon} size={21} />
            {label}
          </a>
        ))}
      </nav>
    </>
  );
}
