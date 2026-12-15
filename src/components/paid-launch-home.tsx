import { dynastyDeckBrand, productName, productTitle, supportMailto } from "../brand/customer-brand";
import { FoilPackFace } from "./foil-pack-face";
import { finishedFoilPack } from "../core/foil-pack-artwork";
import { customerSportNames } from "../core/customer-sports";
import Link from "next/link";
import { preload } from "react-dom";
import { fantasyAssets } from "../brand/fantasy-assets";
import { commercialProducts } from "../core/commercial-billing";
import { commercialPackOffers } from "../core/paid-pack-catalogue";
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

const packTiers = (["STANDARD", "PREMIUM"] as const).map(tier => ({
  tier,
  title: tier === "STANDARD" ? "Standard" : "Premium",
  artwork: finishedFoilPack({ name: "", sport: "afl", count: 9, premium: tier === "PREMIUM" }),
  offers: commercialPackOffers.filter(offer => offer.type === tier).sort((a, b) => a.cards - b.cards),
}));

const topUps = [...commercialProducts].sort((a, b) => a.credits - b.credits);
const guideSteps = [
  { label: "Collect cards", icon: <AdminIcon name="cards" /> },
  { label: "Build lineup", icon: <AppIcon name="lineup" /> },
  { label: "Sell & swap", icon: <AppIcon name="swap" /> },
  { label: "Compete", icon: <AppIcon name="trophy" /> },
];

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
              ? "Collect player cards, build your fantasy team and compete. Eligible Australians aged 18+ get free Core packs after verification."
              : "The fantasy sports card game for Australia."}</p>
            {canRegister
              ? <Link className="dh-button" href="/app/signup">Create your account <AppIcon name="arrow" size={18} /></Link>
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
        <ul id="collect" className="dh-steps" aria-label={`What you can do in ${productName}`}>
          {actions.map(([name, detail, icon]) => <li key={name}><AppIcon name={icon} size={28} /><strong>{name}</strong><small>{detail}</small></li>)}
        </ul>
        <section className="dh-packs" id="packs" aria-labelledby="pack-title">
          <div className="dh-pack-art" aria-hidden="true">
            {packTiers.map(({ artwork }) => artwork && <FoilPackFace key={artwork.key} asset={artwork} sizes="(max-width: 670px) 83px, 129px" loading="lazy" decorative />)}
          </div>
          <div><h2 id="pack-title">Open packs</h2><p>Standard or Premium</p>
            <Link className="dh-button" href={packShopHref()} prefetch={false}>View packs <AppIcon name="arrow" size={17} /></Link>
          </div>
        </section>
        <ul className="dh-sports" aria-label="Available sports">
          {sports.map(([id, art]) => <li key={id}><img src={art} alt="" loading="lazy" />
            <Link href={"/sports/" + id} prefetch={false}><strong>{customerSportNames[id]}</strong></Link>
          </li>)}
        </ul>
        <section className="dh-guide" aria-labelledby="pack-guide">
          <h2 id="pack-guide">Pack prices &amp; how to play</h2>
          <h3 className="dh-guide-heading"><AdminIcon name="credits" />Credit top-ups</h3>
          <ul className="dh-top-ups" aria-label="Australian credit top-ups">
            {topUps.map(product => (
              <li key={product.id}>
                <strong>${product.audCents / 100}</strong>
                <span>{product.credits.toLocaleString("en-AU")} <small>credits</small></span>
              </li>
            ))}
          </ul>
          <p className="dh-guide-caption">App Store and Google Play top-ups are for in-app spending only.</p>
          <div className="dh-pack-prices">
            {packTiers.map(({ tier, title, artwork, offers }) => (
                <section className="dh-tier" data-tier={tier} key={tier} aria-label={title + " pack prices"}>
                  {artwork && <FoilPackFace asset={artwork} sizes="(max-width: 670px) 60px, 120px" loading="lazy" decorative />}
                  <h3>{title}</h3>
                  <dl>
                    {offers.map(offer => (
                      <div key={offer.id}>
                        <dt>{offer.cards} {offer.cards === 1 ? "card" : "cards"}</dt>
                        <dd>{offer.priceCredits.toLocaleString("en-AU")} credits</dd>
                      </div>
                    ))}
                  </dl>
                </section>
            ))}
          </div>
          <div className="dh-odds"><Link className="dh-button" href="/refund-policy#pack-prices">Pack prices &amp; rarity probabilities <AppIcon name="arrow" size={17} /></Link></div>
          <h3 className="dh-guide-heading"><AppIcon name="gamepad" />How to play</h3>
          <ol className="dh-play-steps">
            {guideSteps.map(step => <li key={step.label}>{step.icon}<strong>{step.label}</strong></li>)}
          </ol>
          <div className="dh-odds"><Link className="dh-button" href="/how-to-play">See how to play <AppIcon name="arrow" size={17} /></Link></div>
          <div className="dh-guide-terms">
            <AppIcon name="shield" />
            <div>
              <p>For Australian residents aged 18 or older. Verify your email and an Australian mobile number. Beta credits, cards and packs do not transfer into commercial participation.</p>
              <p>After identity and bank verification, you can <Link href="/profile/withdrawals" prefetch={false}>request a withdrawal</Link> from eligible completed card sales and funded cash prizes.</p>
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
