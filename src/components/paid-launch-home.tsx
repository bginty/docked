import Link from "next/link";
import { FantasyHero, FantasyLogo } from "./fantasy-brand";
import { brand } from "../brand/brand";
import { commercialProducts } from "../core/commercial-billing";

const topUps = [...commercialProducts]
  .sort((a, b) => a.credits - b.credits)
  .map(
    (product) =>
      `A$${product.audCents / 100} for ${product.credits.toLocaleString("en-AU")} credits`,
  );

export function PaidLaunchHome({ canRegister }: { canRegister: boolean }) {
  return (
    <div className="fantasy-public">
      <header>
        <Link href="/" aria-label="Docked home">
          <FantasyLogo />
        </Link>
        <nav aria-label="Account" className="public-account-actions">
          <Link href="/app/login">Log in</Link>
          {canRegister && (
            <Link className="button" href="/app/signup">
              Sign up
            </Link>
          )}
        </nav>
      </header>
      <section className="fantasy-welcome">
        <FantasyHero />
        <div>
          <p className="eyebrow">NFL · AFL · NRL COLLECTIBLE CARDS</p>
          <h1>Docked Fantasy</h1>
          <p>
            Collect AFL, NRL and NFL player cards and build your fantasy team.
            Discover players in Standard and Premium packs. Each limited
            card has a permanent edition serial, with lifetime rarity limits
            that do not reset each season.
          </p>
          <p>One collection, on your phone and in your browser.</p>
          <div className="actions">
            {canRegister ? (
              <Link className="button" href="/app/signup">
                Create your account
              </Link>
            ) : (
              <p role="status">
                Australian public registration is not open yet.
              </p>
            )}
            <Link href="/commercial-policy">
              Pack prices and rarity probabilities
            </Link>
          </div>
          <nav id="get-app" className="actions" aria-label="Download Docked Fantasy">
            <a className="button" href="https://apps.apple.com/au/app/docked-fantasy/id6838915065">Download on the App Store</a>
            <a className="button" href="https://play.google.com/store/apps/details?id=docked.fantasy&amp;gl=AU">Get it on Google Play</a>
          </nav>
          <p className="small-note">
            Australian residents aged 18 or older. Email and an Australian
            mobile number must be verified. Beta credits, cards and packs do not
            transfer into commercial participation.
          </p>
        </div>
      </section>
      <section className="fantasy-stats" aria-label="How Docked works">
        <div>
          <h2>Choose your credits</h2>
          <p>
            {canRegister ? "Buy" : "At launch, buy"} Docked Credits through
            the App Store on iPhone and iPad or Google Play on Android. Your wallet shows the packages
            available on your device and their prices, including GST, before
            checkout. Australian top-ups include {topUps.join(", ")}. Credits
            cannot be withdrawn.
          </p>
        </div>
        <div>
          <h2>Choose your pack</h2>
          <p>
            Standard packs: 1 card for 100 credits, 3 for 300, or 9 for 700.
            Premium packs: 1 card for 700 credits, 3 for 1,900, or 9 for 4,900.
            The same prices apply to NFL, AFL and NRL.
          </p>
          <p>
            Starting with a zero balance, A$7 covers a Standard nine-card pack.
            One A$49 purchase provides exactly 4,900 Docked Credits for a
            Premium nine-card pack.
          </p>
        </div>
        <div>
          <h2>Keep your cards</h2>
          <p>
            Review the card count, price and rarity probabilities before buying.
            Your completed purchase and allocated cards are saved for recovery
            after a reload. Find your collection in My Cards.
          </p>
          <p>
            Build a practice team from your collection. Check Market for current
            fixed-price listings and open swap periods. Core cards can be
            swapped during an open period. Practice results earn no prizes.
          </p>
        </div>
      </section>
      <footer>
        <p>DOCKED · {brand.tagline}</p>
        <p>
          Docked is independent and does not claim endorsement by a league, club
          or player.
        </p>
        <Link href="/privacy">Privacy</Link> · <Link href="/terms">Terms</Link>{" "}
        · <Link href="/refund-policy">Purchases and refunds</Link> ·{" "}
        <a href="mailto:support@docked.com.au">Support</a>
      </footer>
    </div>
  );
}
