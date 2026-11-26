import Link from "next/link";
import type { PublicSport } from "@/core/public-customer";
import { finishedFoilPack } from "@/core/foil-pack-artwork";
import { AppIcon } from "./app-icon";
import {
  openingPrizeSeason,
  openingPrizeRound,
  openingRoundPrizes,
} from "@/core/opening-round-prizes";

const ranks = ["", "1st", "2nd", "3rd", "4th", "5th"];

export function OpeningRoundPrizes({ sport }: { sport: PublicSport }) {
  const groups = openingRoundPrizes(
    sport,
    openingPrizeSeason,
    openingPrizeRound,
  );
  const league = sport.toUpperCase();
  const leaderboard = `/fantasy/results?sport=${sport}`;
  if (!groups.length)
    return (
      <section className="fantasy-panel">
        <h1>{league} prizes</h1>
        <p>No {league} prizes are scheduled.</p>
        <Link href={leaderboard}>View leaderboard</Link>
      </section>
    );
  return (
    <section className="round-prizes" aria-labelledby="round-prizes-title">
      <header className="round-prizes-hero" data-sport={sport}>
        <h1 id="round-prizes-title" aria-label={`${league} prizes`}>
          <span>{league}</span> <strong>Prizes</strong>
        </h1>
      </header>
      <div className="round-prizes-intro">
        <h2>
          {league} {openingPrizeSeason} · Round {openingPrizeRound}
        </h2>
        <p>
          <span className="round-prizes-info" aria-hidden="true">
            i
          </span>
          Planned prizes. Entries are closed. Practice results earn no prizes.
        </p>
      </div>
      <div className="round-prizes-formats">
        {groups.map((group) => {
          const premium = group.tier === "Premium";
          const art = finishedFoilPack({
            name: group.tier,
            sport,
            premium,
            count: group.cardsPerPack,
          });
          return (
            <section
              className="round-prizes-card"
              data-tier={group.tier}
              key={group.format}
            >
              <h3>
                <AppIcon name={premium ? "points" : "trophy"} size={25} />
                {group.format}
              </h3>
              <div className="round-prizes-card-body">
                <dl>
                  {group.placements.map((row) => (
                    <div className="round-prizes-placement" key={row.first}>
                      <dt data-place={row.first}>
                        {row.first === row.last
                          ? ranks[row.first]
                          : `${ranks[row.first]}–${ranks[row.last]}, each`}
                      </dt>
                      <dd>
                        {row.aud > 0 && (
                          <strong>A${row.aud.toLocaleString("en-AU")}</strong>
                        )}
                        {row.packs > 0 && (
                          <span>
                            {row.aud > 0 ? " + " : ""}
                            {row.packs} {group.tier} {group.cardsPerPack}-card
                            packs
                          </span>
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
                {art && (
                  <div className="round-prizes-packs" aria-hidden="true">
                    {[0, 1, 2].map((layer) => (
                      <img
                        key={layer}
                        src={art.src}
                        srcSet={art.srcSet}
                        sizes="(max-width: 420px) 76px, 110px"
                        alt=""
                        width="240"
                        height="360"
                      />
                    ))}
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>
      <Link className="round-prizes-leaderboard" href={leaderboard}>
        <AppIcon name="edge" size={19} /> View leaderboard{" "}
        <AppIcon name="arrow" size={18} />
      </Link>
    </section>
  );
}
