import { FoilPackFace } from "./foil-pack-face";
import { finishedFoilPack } from "../core/foil-pack-artwork";
import { customerSportNames } from "../core/customer-sports";
import Link from "next/link";
import { fantasyAssets } from "../brand/fantasy-assets";
import { commercialProducts } from "../core/commercial-billing";
import { rarityRule, type Rarity } from "../core/card-rarity";
import { packShopHref } from "../core/pack-presentation";
import { AppIcon, type AppIconName } from "./app-icon";
import { CollectibleFace } from "./collectible-face";

const actions: readonly [string, string, AppIconName][] = [
  ["Discover", "New players", "search"],
  ["Own", "Your collection", "save"],
  ["Collect", "Rare editions", "points"],
  ["Keep", "Season to season", "shield"],
  ["Exchange", "Sell & swap", "share"],
  ["Dominate", "Your lineup", "trophy"],
];

const showcase: readonly [string, string, Rarity][] = [
  ["Nick Daicos", "Collingwood", "RARE"],
  ["Marcus Bontempelli", "Western Bulldogs", "ELITE"],
  ["Isaac Heeney", "Sydney", "LEGENDARY"],
];

const sports = [
  ["Footy", "/brand/docked/prizes/afl-stadium.webp"],
  ["Rugby", "/brand/docked/prizes/nrl-stadium.webp"],
  ["Gridiron", "/brand/docked/admin/sidebar-football.webp"],
];

const samplePacks = [false, true].map(premium => finishedFoilPack({ name: "", sport: "afl", count: 9, premium }));

const topUps = [...commercialProducts].sort((a, b) => a.credits - b.credits)
  .map(p => `A$${p.audCents / 100} for ${p.credits.toLocaleString("en-AU")}`);

export function PaidLaunchHome({ canRegister }: { canRegister: boolean }) {
  return (
    <div className="docked-home">
      <header className="dh-header">
        <Link href="/" aria-label="Docked Fantasy home" className="dh-brand">
          <img src={fantasyAssets.compact} width="400" height="63" alt="Docked" />
        </Link>
        <nav aria-label="Main navigation">
          <a className="dh-desktop-link" href="#collect">Collect</a>
          <a className="dh-desktop-link" href="#packs">Packs</a>
          <Link href="/app/login">Log in</Link>
          <a className="dh-button dh-download" href="#get-app">Download app</a>
        </nav>
      </header>
      <section className="dh-hero" aria-labelledby="home-title">
        <div className="dh-wrap dh-hero-inner">
          <div className="dh-copy">
            <h1 id="home-title"><span>Collect</span> <span>Build</span> <span>Exchange</span> <em>Dominate</em></h1>
            <p>The fantasy sports card game for Australia.</p>
            {canRegister
              ? <Link className="dh-button" href="/app/signup">Create your account <AppIcon name="arrow" size={18} /></Link>
              : <p role="status">Australian public registration is not open yet.</p>}
            <nav className="dh-stores" id="get-app" aria-label="Download Docked Fantasy">
              <a href="https://apps.apple.com/au/app/docked-fantasy/id6838915065"><img src="/brand/docked/home/app-store.svg" width="120" height="40" alt="Download on the App Store" /></a>
              <a href="https://play.google.com/store/apps/details?id=docked.fantasy&amp;gl=AU"><img src="/brand/docked/home/google-play.webp" width="135" height="40" alt="Get it on Google Play" /></a>
            </nav>
          </div>
          <div className="dh-product" role="img" aria-label="Docked’s My Collection screen and three example player cards, with Isaac Heeney in Legendary gold">
            <div className="dh-phone" aria-hidden="true"><div className="dh-phone-screen"><img className="dh-phone-logo" src={fantasyAssets.compact} width="400" height="63" alt="" /><div className="dh-phone-tabs">{Object.entries(customerSportNames).map(([id, label]) => <span key={id} data-selected={id === "afl"}>{label}</span>)}</div><img src="/brand/docked/home/footy-collection.webp" width="390" height="534" alt="" fetchPriority="high" /></div></div>
            <div className="dh-fan" aria-hidden="true">{showcase.map(([name, team, tier]) => (
              <div className="dh-card" key={name}><CollectibleFace showNumber={false} card={{ name, team, sport: "afl", position: "MID", tier, serial: 1, max_supply: rarityRule(tier).lifetimeCap ?? undefined }} /></div>
            ))}</div>
          </div>
        </div>
      </section>
      <div className="dh-wrap dh-body">
        <ul id="collect" className="dh-steps" aria-label="What you can do in Docked">
          {actions.map(([name, detail, icon]) => <li key={name}><AppIcon name={icon} size={28} /><strong>{name}</strong><small>{detail}</small></li>)}
        </ul>
        <section className="dh-packs" id="packs" aria-labelledby="pack-title">
          <div className="dh-pack-art" aria-hidden="true">
            {samplePacks.map(asset => asset && <FoilPackFace key={asset.key} asset={asset} sizes="140px" loading="lazy" decorative />)}
          </div>
          <div><h2 id="pack-title">Open packs</h2><p>Standard or Premium</p>
            <Link className="dh-button" href={packShopHref()}>View packs <AppIcon name="arrow" size={17} /></Link>
          </div>
        </section>
        <ul className="dh-sports" aria-label="Available sports">
          {sports.map(([league, art]) => <li key={league}><img src={art} alt="" loading="lazy" /><strong>{league}</strong></li>)}
        </ul>
        <details className="dh-guide">
          <summary>Pack prices &amp; how to play</summary>
          <p>Australian top-ups, including GST: {topUps.join(", ")} credits. App Store and Google Play top-ups are for in-app spending only.</p>
          <p>After identity and bank verification, you can <Link href="/profile/withdrawals">request a withdrawal</Link> from eligible completed card sales and funded cash prizes.</p>
          <p>Standard packs: 1 card for 100 credits, 3 for 300, or 9 for 700. Premium packs: 1 card for 700 credits, 3 for 1,900, or 9 for 4,900. One A$49 purchase provides exactly 4,900 credits.</p>
          <p>Check Market for fixed-price listings and open swap periods. Core cards can be swapped during an open period. Practice results earn no prizes.</p>
          <p>For Australian residents aged 18 or older. Verify your email and an Australian mobile number. Beta credits, cards and packs do not transfer into commercial participation.</p>
          <Link href="/commercial-policy">Pack prices and rarity probabilities</Link>
        </details>
        <footer className="dh-footer">
          <nav aria-label="Help and policies"><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/refund-policy">Purchases and refunds</Link><a href="mailto:support@docked.com.au">Support</a></nav>
          <p>Australia · 18+ · Docked is independent and does not claim endorsement by a league, club or player.</p>
        </footer>
      </div>
    </div>
  );
}
