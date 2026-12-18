import { dynastyDeckBrand, productName, productTitle, supportMailto } from "../brand/customer-brand";
import { FoilPackFace } from "./foil-pack-face";
import { finishedFoilPack } from "../core/foil-pack-artwork";
import { customerSportNames } from "../core/customer-sports";
import Link from "next/link";
import { preload } from "react-dom";
import { fantasyAssets } from "../brand/fantasy-assets";
import { rarityRule, type Rarity } from "../core/card-rarity";
import { packShopHref } from "../core/pack-presentation";
import { AppIcon, type AppIconName } from "./app-icon";
import { AdminIcon } from "./admin-icon";
import { CollectibleFace } from "./collectible-face";

const actions: readonly [string, string, AppIconName][] = dynastyDeckBrand ? [
  ["Discover", "New players", "search"],
  ["Collect", "Player cards", "save"],
  ["Build", "Your lineup", "lineup"],
  ["Compete", "Each round", "trophy"],
  ["Trade", "Sell & swap", "swap"],
  ["Keep", "Season to season", "shield"],
] : [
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
  ["afl", "/brand/docked/prizes/afl-stadium.webp"],
  ["nrl", "/brand/docked/prizes/nrl-stadium.webp"],
  ["nfl", "/brand/docked/admin/sidebar-football.webp"],
] as const;

const starterPacks = sports.map(([sport]) =>
  finishedFoilPack({ name: "Core starter", sport, count: 9, core: true }),
);

export function PaidLaunchHome({ canRegister }: { canRegister: boolean }) {
  preload("/brand/docked/packs/daily-core/stadium.webp", { as: "image", fetchPriority: "high" });
  return (
    <div className="docked-home" data-customer-ui="">
      <header className="dh-header">
        <Link href="/" aria-label={`${productTitle} home`} className="dh-brand">
          <img src={fantasyAssets.compact} width="400" height="63" alt={productName} />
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
            <h1 id="home-title">
              {dynastyDeckBrand
                ? <><span>Build</span> <span>your</span> <em>dynasty</em></>
                : <><span>Collect</span> <span>Build</span> <span>Exchange</span> <em>Dominate</em></>}
            </h1>
            <p>{dynastyDeckBrand && canRegister
              ? "Collect player cards, build your fantasy team and compete for free across three sports."
              : "The fantasy sports card game for Australia."}</p>
            {canRegister
              ? <Link className="dh-button" href="/app/signup">Play for free <AppIcon name="arrow" size={18} /></Link>
              : <p role="status">Australian public registration is not open yet.</p>}
            {dynastyDeckBrand && (
              <div className="dh-returning">
                Played Docked Fantasy? <Link href="/app/login">Log in as usual</Link>
              </div>
            )}
            <nav className="dh-stores" id="get-app" aria-label={`Download ${productTitle}`}>
              <a href="https://apps.apple.com/au/app/docked-fantasy/id6838915065"><img src="/brand/docked/home/app-store.svg" width="120" height="40" alt="Download on the App Store" /></a>
              <a href="https://play.google.com/store/apps/details?id=docked.fantasy&amp;gl=AU"><img src="/brand/docked/home/google-play.webp" width="135" height="40" alt="Get it on Google Play" /></a>
              {dynastyDeckBrand && (
                <span className="dh-apple-note">On iPhone, the App Store may still say Docked Fantasy.</span>
              )}
            </nav>
          </div>
          <div className="dh-product" role="img" aria-label={`${productName}’s My Collection screen and three example player cards, with Isaac Heeney in Legendary gold`}>
            <div className="dh-phone" aria-hidden="true"><div className="dh-phone-screen"><img className="dh-phone-logo" src={fantasyAssets.compact} width="400" height="63" alt="" /><div className="dh-phone-tabs">{Object.entries(customerSportNames).map(([id, label]) => <span key={id} data-selected={id === "afl"}>{label}</span>)}</div><img src="/brand/docked/home/footy-collection.webp" width="390" height="534" alt="" fetchPriority="high" /></div></div>
            <div className="dh-fan" aria-hidden="true">{showcase.map(([name, team, tier]) => (
              <div className="dh-card" key={name}><CollectibleFace showNumber={false} card={{ name, team, sport: "afl", position: "MID", tier, serial: 1, max_supply: rarityRule(tier).lifetimeCap ?? undefined }} /></div>
            ))}</div>
          </div>
        </div>
      </section>
      <div className="dh-wrap dh-body">
        <ul id="collect" className="dh-sports" aria-label="Available sports">
          {sports.map(([id, art]) => <li key={id}><img src={art} alt="" loading="lazy" />
            <Link href={"/sports/" + id} prefetch={false}><strong>{customerSportNames[id]}</strong></Link>
          </li>)}
        </ul>
        {canRegister && (
          <section className="dh-welcome" id="packs" aria-labelledby="pack-title">
            <div>
              <span className="dh-kicker">New members</span>
              <h2 id="pack-title"><em>15 free</em> Core packs</h2>
              <p>5 packs per sport. <span>9 cards per pack.</span></p>
              <Link className="dh-button" href="/app/signup">Start for free <AppIcon name="arrow" size={18} /></Link>
            </div>
            <div className="dh-starters" aria-hidden="true">
              {starterPacks.map(asset => asset && (
                <FoilPackFace key={asset.key} asset={asset} sizes="(max-width: 670px) 24vw, 170px" loading="lazy" decorative />
              ))}
            </div>
            <p className="dh-eligibility">For eligible Australian residents aged 18+ who verify their email and Australian mobile.</p>
          </section>
        )}
        <section className="dh-benefits" id={canRegister ? undefined : "packs"} aria-label="Playing and withdrawing">
          <div>
            <AdminIcon name="cards" />
            <h2>Free daily packs</h2>
            <p>Claim 3 free Core cards in each sport every 24 hours.</p>
          </div>
          <div>
            <AdminIcon name="trophy" />
            <h2>Free Core competitions</h2>
            <p>Pick a Core team in Aussie Rules or Rugby League with no salary cap.</p>
          </div>
          <div>
            <AdminIcon name="wallet" />
            <h2>Bank withdrawals</h2>
            <p>We aim to send funds within <strong>1 business day</strong> of approval. Bank processing times vary.</p>
          </div>
        </section>
        <section className="dh-guide" aria-labelledby="play-guide">
          <h2 id="play-guide" className="dh-guide-heading"><AppIcon name="gamepad" />How to play</h2>
          <ul className="dh-steps">
            {actions.map(([name, detail, icon]) => <li key={name}><AppIcon name={icon} size={28} /><strong>{name}</strong><small>{detail}</small></li>)}
          </ul>
          <div className="dh-guide-links">
            <Link className="dh-button" href="/how-to-play">See how to play <AppIcon name="arrow" size={17} /></Link>
            <Link href={packShopHref()} prefetch={false}>View packs</Link>
            <Link href="/refund-policy#pack-prices">Pack prices &amp; rarity probabilities</Link>
          </div>
          <div className="dh-guide-terms">
            <AppIcon name="shield" />
            <div>
              {!canRegister && <p>For Australian residents aged 18 or older. Verify your email and an Australian mobile number.</p>}
              <p>After identity and bank verification, you can <Link href="/profile/withdrawals" prefetch={false}>request a withdrawal</Link> from eligible completed card sales and funded cash prizes. App Store and Google Play top-ups are for in-app spending only.</p>
              <p>Beta credits, cards and packs do not transfer into commercial participation.</p>
            </div>
          </div>
        </section>
        <footer className="dh-footer">
          <nav aria-label="Help and policies"><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link><Link href="/refund-policy">Purchases and refunds</Link><a href={supportMailto}>Support</a></nav>
          <p>Australia · 18+ · {productName} is independent and does not claim endorsement by a league, club or player.</p>
        </footer>
      </div>
    </div>
  );
}
