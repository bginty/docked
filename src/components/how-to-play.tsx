import { creditName } from "../brand/customer-brand";
import Link from "next/link";
import { approvedAustralianLineup } from "@/core/approved-australian-rules";
import { nflSeven } from "@/core/nfl-seven";
import { customerSportNames, type CustomerSport } from "@/core/customer-sports";
import { finishedFoilPack } from "@/core/foil-pack-artwork";
import { packShopHref } from "@/core/pack-presentation";
import { AppIcon } from "./app-icon";
import { FoilPackFace } from "./foil-pack-face";
import { PlayerJersey } from "./player-jersey";

const positions = {
  nfl: ["QB", "RB", "WR"],
  afl: ["DEF", "MID", "FWD"],
  nrl: ["WFB", "MID", "EDG"],
} as const;

const stadiums = {
  nfl: "/brand/docked/admin/sidebar-football.webp",
  afl: "/brand/docked/prizes/afl-stadium.webp",
  nrl: "/brand/docked/prizes/nrl-stadium.webp",
};

function PackIllustration({ sport }: { sport: CustomerSport }) {
  return (
    <div className="guide-art guide-packs" aria-hidden="true">
      {[false, true].map((core) => {
        const art = finishedFoilPack({
          name: "",
          sport,
          count: core ? 3 : 9,
          core,
        });
        return (
          art && (
            <FoilPackFace key={art.key} asset={art} sizes="76px" decorative />
          )
        );
      })}
    </div>
  );
}

function LineupIllustration({ sport }: { sport: CustomerSport }) {
  return (
    <div className="guide-art guide-field" aria-hidden="true">
      <div className="guide-formation">
        {positions[sport].map((position) => (
          <span key={position}>
            <PlayerJersey
              card={{ sport, colour: "#1258a3", accentColour: "#c3ebff" }}
              showNumber={false}
            />
            <b>{position}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

export function HowToPlay({ sport }: { sport: CustomerSport }) {
  const label = customerSportNames[sport];
  const gridiron = sport === "nfl";
  const lineup = gridiron ? nflSeven : approvedAustralianLineup(sport);
  const positionsText = {
    afl: "6 backs, 8 midfielders, 6 forwards and 2 rucks. A player with two positions can fill either one, once per team.",
    nrl: "2 fullbacks or wings, 2 centres, 2 halves, 3 middle forwards and 1 Flex. The other 3 spots are 2 edge forwards and a hooker (HOK) in the new format, or 3 edge forwards in earlier rounds. Any position can fill Flex.",
    nfl: "1 quarterback, 2 running backs, 2 wide receivers, 1 tight end and 1 Flex. Use a running back, wide receiver or tight end at Flex.",
  }[sport];
  const questions = [
    [
      "Can I start without buying packs?",
      `Yes. Use eligible Core cards to build your ${label} team. Check My Packs for starter packs or claim a free daily pack when it’s available.`,
    ],
    [
      "Do selected cards stay in My Cards?",
      "Yes. Putting a card in your team keeps it in your collection.",
    ],
    [
      "Can I use the same player in different competitions?",
      "Yes. Use a different eligible copy in each team. A player can fill one position per lineup.",
    ],
    [
      "What happens if a player doesn’t play?",
      "A confirmed non-appearance earns zero. If the statistics are still missing, the score stays pending. There’s no automatic substitute.",
    ],
    [
      "What if my team is incomplete?",
      gridiron
        ? "From Round 14, each player you select earns points in either format, and each empty position scores zero."
        : `Add one player to appear on the upcoming leaderboard. Your picks stay private. To use Enter Team in an open round, fill all ${lineup.slots.length} positions first.`,
    ],
    [
      "Do I need to pick my team again every round?",
      gridiron
        ? "Your entered All Star and Traditional teams carry into the next round of the season automatically. Eligible cards stay in their positions. Open My Team if you want to swap players. Clearing a team leaves it empty."
        : "My Team keeps your picks. In the next free competition round, eligible players from your last entry are preselected. Make any swaps, then tap Enter Team before lockout.",
    ],
    [
      "Does card rarity affect my score?",
      "In Traditional and All Star, a 50-point game earns 50 points for Core and 70 for Legendary (1.4×)." + (gridiron ? "" : " In Core, every card scores at 1.0×."),
    ],
  ];
  return (
    <article className="play-guide">
      <header
        className="guide-hero"
        style={{
          backgroundImage: `linear-gradient(90deg, #041223 8%, #041223b3 48%, transparent 85%), url("${stadiums[sport]}")`,
        }}
      >
        <p>{label}</p>
        <h1>
          How to <em>play</em>
        </h1>
      </header>
      <ol className="guide-steps" aria-label="How to play in six steps">
        <li>
          <div
            className="guide-art guide-sport-photo"
            aria-hidden="true"
            style={{ backgroundImage: `url("${stadiums[sport]}")` }}
          />
          <div className="guide-instruction">
            <h2>
              <span aria-hidden="true">01</span> Choose your sport
            </h2>
            <p>
              Use the sport tabs to switch between Aussie Rules, Rugby League and American Football.
              Each has its own collection, teams and competitions.
            </p>
          </div>
        </li>
        <li>
          <PackIllustration sport={sport} />
          <div className="guide-instruction">
            <h2>
              <span aria-hidden="true">02</span> Start your collection
            </h2>
            <p>
              New eligible members get 5 free Core 9-card packs in each sport after verification.
              Open your {label} packs in{" "}
              <Link prefetch={false} href={packShopHref(sport, "mine")}>
                My Packs
              </Link>
              . You’ll also find purchased and awarded packs there.
            </p>
            <p>
              For a separate three-card Core pack, go to{" "}
              <Link prefetch={false} href={packShopHref(sport)}>
                Free &amp; paid packs
              </Link>
              {" "}and tap <strong>Claim free daily pack</strong>.
              Each sport has its own 24-hour timer.
            </p>
          </div>
        </li>
        <li>
          <div className="guide-art guide-symbol" aria-hidden="true">
            <AppIcon name="trophy" size={44} />
          </div>
          <div className="guide-instruction">
            <h2>
              <span aria-hidden="true">03</span> Choose your competition
            </h2>
            <p>
              <strong>Traditional</strong> gives you a $
              {lineup.salaryCap.toLocaleString("en-AU")} fantasy salary cap.{" "}
              <strong>All Star</strong> has no cap. {!gridiron && <><strong>Core</strong> accepts Core cards at 1.0× with no salary cap. </>}Picking players costs no
              {creditName}.
            </p>
          </div>
        </li>
        <li>
          <LineupIllustration sport={sport} />
          <div className="guide-instruction">
            <h2>
              <span aria-hidden="true">04</span> Pick your team
            </h2>
            <p>
              <strong>{lineup.slots.length} positions.</strong> {positionsText}
            </p>
            <p>
              Tap a slot to choose an eligible, unlisted card you own. Each
              player can appear once. Search by name or sort by <strong>Rarest first</strong>.
              {!gridiron && <> In an open round’s picker, use <strong>Rarity</strong> to filter.</>}
            </p>
          </div>
        </li>
        <li>
          <div className="guide-art guide-symbol" aria-hidden="true">
            <AppIcon name="save" size={40} />
          </div>
          <div className="guide-instruction">
            <h2>
              <span aria-hidden="true">05</span> Set your team before lockout
            </h2>
            {gridiron ? (
              <p>
                Pick or replace a player in the open round. Changes save automatically.
                Look for confirmation such as <strong>Round 14 team saved.</strong> Enter before the first kickoff. From Round 14, each player locks at their own kickoff. An entered team can swap unstarted players or fill empty positions. If a kickoff time is unconfirmed, the player locks at the round opener.
              </p>
            ) : (
              <p>
                My Team saves each pick automatically. Look for <strong>Team saved.</strong>
                {" "}To join an open competition, complete its lineup and tap <strong>Enter Team</strong>
                {" "}once. Look for <strong>Team entry confirmed</strong>. Later changes in that
                competition update your entry until its deadline.
              </p>
            )}
          </div>
        </li>
        <li>
          <div
            className="guide-art guide-symbol guide-results-art"
            aria-hidden="true"
          >
            <AppIcon name="edge" size={44} />
          </div>
          <div className="guide-instruction">
            <h2>
              <span aria-hidden="true">06</span> Follow results and prizes
            </h2>
            <p>
              {gridiron ? (
                <>
                  Open Play for player points. On the{" "}
                  <Link
                    prefetch={false}
                    href={`/fantasy/results?sport=${sport}`}
                  >
                    Leaderboard
                  </Link>
                  , Round ranks that week. Season adds points from Round 13
                  onwards in the same format.
                </>
              ) : (
                <>
                  The{" "}
                  <Link
                    prefetch={false}
                    href={`/fantasy/results?sport=${sport}`}
                  >
                    Leaderboard
                  </Link>{" "}
                  shows {label} teams by round and format. Season totals include
                  finalised rounds only. Practice earns no prizes.
                </>
              )}
            </p>
            <p>
              See{" "}
              <Link prefetch={false} href={`/fantasy/prizes?sport=${sport}`}>
                Prizes
              </Link>{" "}
              for rewards and entry status, and{" "}
              <Link prefetch={false} href="/terms">
                Terms
              </Link>{" "}
              for eligibility.
            </p>
          </div>
        </li>
      </ol>
      <section className="guide-faq">
        <h2>Collect and trade</h2>
        <p>In My Cards, filter by position or team. Tap a card and flip it for player details. A limited edition number identifies a copy. Its lifetime limit is the maximum that can be issued, not the number left.</p>
        <p>In Market, check the exact card, price and any fee before you confirm a purchase or swap. A listing does not guarantee a sale or a future price.</p>
        <h2>Common questions</h2>
        {questions.map(([question, answer]) => (
          <details key={question}>
            <summary>{question}</summary>
            <p>{answer}</p>
          </details>
        ))}
      </section>
      <div className="guide-actions">
        <Link
          prefetch={false}
          className="pack-control primary"
          href={`/fantasy/play?sport=${sport}`}
        >
          Go to Play <AppIcon name="arrow" size={18} />
        </Link>
        <Link
          prefetch={false}
          className="pack-control secondary"
          href={`/fantasy/scoring/how-it-works?sport=${sport}`}
        >
          Scoring rules
        </Link>
      </div>
    </article>
  );
}
