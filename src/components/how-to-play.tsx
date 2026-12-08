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
    afl: "6 backs, 8 midfielders, 6 forwards and 2 rucks.",
    nrl: "2 fullbacks or wings, 2 centres, 2 halves, 3 edge forwards, 3 middle forwards and 1 Flex. Any of these five position groups can fill Flex.",
    nfl: "1 quarterback, 2 running backs, 2 wide receivers, 1 tight end and 1 Flex. Use a running back, wide receiver or tight end at Flex.",
  }[sport];
  const questions = [
    [
      "Can I start without buying packs?",
      `Yes. Claim your free daily ${label} pack and use eligible Core cards to build your team.`,
    ],
    [
      "Do selected cards stay in My Cards?",
      "Yes. Putting a card in your team keeps it in your collection.",
    ],
    [
      "Can I use the same player in both competitions?",
      "In My Team, yes, if you own two eligible copies. Use a different copy in each format. A player can fill only one position per lineup.",
    ],
    [
      "What happens if a player doesn’t play?",
      "A confirmed non-appearance earns zero. If the statistics are still missing, the score stays pending. There’s no automatic substitute.",
    ],
    [
      "What if my team is incomplete?",
      gridiron
        ? "From Round 14, save the players you have in either format. They earn their points, and each empty position scores zero."
        : `You can save a private team with empty positions. To use Enter Team in an open round, fill all ${lineup.slots.length} positions first.`,
    ],
    [
      "Do I need to pick my team again every round?",
      gridiron
        ? "Your saved players can appear when you open the next round. Check them and tap Save for that round in each format you want to enter, even if you keep every player."
        : "My Team keeps your saved picks. When a competition opens, enter your lineup for that round and check for confirmation.",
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
              Use the sport tabs to switch between Footy, Rugby and Gridiron.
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
              In{" "}
              <Link prefetch={false} href={packShopHref(sport)}>
                Buy Packs
              </Link>
              , tap <strong>Claim daily pack</strong> for three free Core cards.
              Each sport has its own 24-hour timer. Open purchased or awarded
              packs in{" "}
              <Link prefetch={false} href={packShopHref(sport, "mine")}>
                My Packs
              </Link>
              .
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
              <strong>All Star</strong> has no cap. Picking players costs no
              Docked Credits.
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
              <span aria-hidden="true">05</span> Save before lockout
            </h2>
            {gridiron ? (
              <p>
                Save in the open round and check the confirmation. For example,{" "}
                <strong>Save Round 14 team</strong> shows{" "}
                <strong>Round 14 team saved.</strong> Everyone locks at the
                first kickoff. You can still view that lineup and edit a later
                open round.
              </p>
            ) : (
              <p>
                Tap <strong>Save team</strong> and look for{" "}
                <strong>Team saved.</strong> This keeps your private lineup. In
                an open competition, tap <strong>Enter Team</strong> and look
                for <strong>Team entry confirmed</strong>. The whole entry locks
                at the displayed deadline. Later draft edits apply only to your
                draft.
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
                  shows published {label} rounds. Season standings are currently
                  available for Gridiron. Practice earns no prizes.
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
        <h2>Common questions</h2>
        {questions.map(([question, answer]) => (
          <details key={question}>
            <summary>{question}</summary>
            <p>{answer}</p>
          </details>
        ))}
        <details>
          <summary>Does card rarity affect my score?</summary>
          <p>
            {gridiron
              ? "Yes. In Gridiron round entries, both All Star and Traditional apply the card’s rarity multiplier to the player’s base points."
              : `Private ${label} teams earn no points in either format. Under the ${label} event rules shown in Scoring, a player earns base points at 1.0×. For a past competition, check its saved Rules.`}
          </p>
        </details>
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
