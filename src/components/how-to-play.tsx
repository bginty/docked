import Link from "next/link";
import { rarityPoints, rarityRule } from "@/core/card-rarity";
import { customerSportNames, type CustomerSport } from "@/core/customer-sports";
import { finishedFoilPack } from "@/core/foil-pack-artwork";
import { packShopHref } from "@/core/pack-presentation";
import { AppIcon } from "./app-icon";
import { FoilPackFace } from "./foil-pack-face";
import { PlayerJersey } from "./player-jersey";

const positions = {
  nfl: ["QB", "RB", "WR"],
  afl: ["DEF", "MID", "FWD"],
  nrl: ["HOK", "MID", "EDG"],
} as const;

const stadiums = {
  nfl: "/brand/docked/admin/sidebar-football.webp",
  afl: "/brand/docked/prizes/afl-stadium.webp",
  nrl: "/brand/docked/prizes/nrl-stadium.webp",
};

function PackIllustration({ sport }: { sport: CustomerSport }) {
  return (
    <div className="guide-art guide-packs" aria-hidden="true">
      {[false, true].map(premium => {
        const art = finishedFoilPack({ name: "", sport, count: 9, premium });
        return art && <FoilPackFace key={art.key} asset={art} sizes="76px" decorative />;
      })}
    </div>
  );
}

function LineupIllustration({ sport }: { sport: CustomerSport }) {
  return (
    <div className="guide-art guide-field" aria-hidden="true">
      <div className="guide-formation">
        {positions[sport].map(position => (
          <span key={position}>
            <PlayerJersey card={{ sport, colour: "#1258a3", accentColour: "#c3ebff" }} showNumber={false} />
            <b>{position}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

export function HowToPlay({ sport }: { sport: CustomerSport }) {
  const label = customerSportNames[sport];
  const elite = rarityRule("ELITE");
  const basePoints = 10;
  const multiplier = elite.multiplierTenths / 10;
  const cardPoints = rarityPoints(basePoints * 100, elite.multiplierTenths) / 100;
  return (
    <article className="play-guide">
      <header className="guide-hero" style={{ backgroundImage: `linear-gradient(90deg, #041223 8%, #041223b3 48%, transparent 85%), url("${stadiums[sport]}")` }}>
        <p>{label}</p>
        <h1>How to <em>play</em></h1>
      </header>
      <ol className="guide-steps" aria-label="How to play in three steps">
        <li>
          <PackIllustration sport={sport} />
          <div className="guide-instruction">
            <h2><span aria-hidden="true">01</span> Collect your cards</h2>
            <p>Open a pack in <Link prefetch={false} href={packShopHref(sport, "mine")}>My Packs</Link> or find a player on the Market. Your players appear in <strong>My Cards</strong>.</p>
          </div>
        </li>
        <li>
          <LineupIllustration sport={sport} />
          <div className="guide-instruction">
            <h2><span aria-hidden="true">02</span> Build your team</h2>
            <p>Choose <strong>All Star</strong> for no salary cap or <strong>Traditional</strong> for a capped team. Tap a position, choose a player and save before lockout.</p>
          </div>
        </li>
        <li>
          <div className="guide-art guide-score" role="img" aria-label={`Example: ${basePoints} base points times the Elite multiplier of ${multiplier} gives ${cardPoints} points.`}>
            <span>Elite example</span>
            <b>{basePoints} <i>×</i> {multiplier}</b>
            <strong>{cardPoints} <small>pts</small></strong>
          </div>
          <div className="guide-instruction">
            <h2><span aria-hidden="true">03</span> Follow your score</h2>
            <p>Your players’ match points add up to your team score. Some rounds apply a card multiplier. Find your rank on the <Link prefetch={false} href={`/fantasy/results?sport=${sport}`}>Leaderboard</Link>.</p>
          </div>
        </li>
      </ol>
      <div className="guide-actions">
        <Link prefetch={false} className="pack-control primary" href={`/fantasy/play?sport=${sport}`}>Go to Play <AppIcon name="arrow" size={18} /></Link>
        <Link prefetch={false} className="pack-control secondary" href={`/fantasy/scoring/how-it-works?sport=${sport}`}>Scoring rules</Link>
      </div>
    </article>
  );
}
