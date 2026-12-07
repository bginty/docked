"use client";

import { useState } from "react";
import { FoilPackFace } from "./foil-pack-face";
import { sportDisplayName } from "@/core/customer-sports";
import Link from "next/link";
import type { PublicSport } from "@/core/public-customer";
import { finishedFoilPack } from "@/core/foil-pack-artwork";
import { AppIcon } from "./app-icon";
import {
  openingPrizeSeason,
  openingPrizeRound,
  prizesForPeriod,
} from "@/core/opening-round-prizes";

const ranks = ["", "1st", "2nd", "3rd", "4th", "5th"];
const periods = [
  { id: "opening", label: `Round ${openingPrizeRound}`, heading: `Round ${openingPrizeRound}` },
  { id: "weekly", label: "Weekly", heading: "Weekly prizes" },
  { id: "season", label: "Season", heading: "Season champions" },
] as const;

export function OpeningRoundPrizes({ sport }: { sport: PublicSport }) {
  const [period, setPeriod] = useState<(typeof periods)[number]>(periods[0]);
  const groups = prizesForPeriod(sport, openingPrizeSeason, period.id);
  const league = sportDisplayName(sport);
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
      <div
        className="standings-segments round-prizes-periods"
        role="group"
        aria-label="Prize period"
      >
        {periods.map((option) => (
          <button
            type="button"
            key={option.id}
            aria-pressed={period.id === option.id}
            onClick={() => setPeriod(option)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="round-prizes-intro">
        <h2 aria-live="polite" aria-atomic="true">
          {league} {openingPrizeSeason} · {period.heading}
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
          const art =
            group.placements.some((row) => row.packs > 0) &&
            finishedFoilPack({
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
              <dl className="round-prizes-card-body">
                {group.placements.map((row) => {
                  const picturedPack =
                    row.first === 2 && row.last === 2 && row.packs > 0 && art;
                  const packLabel = `${row.packs} ${group.tier} ${group.cardsPerPack}-card packs`;
                  return (
                    <div className="round-prizes-placement" key={row.first}>
                      <dt data-place={row.first}>
                        {row.first === row.last ? (
                          ranks[row.first]
                        ) : (
                          <>
                            <span>
                              {ranks[row.first]}–{ranks[row.last]},
                            </span>{" "}
                            each
                          </>
                        )}
                      </dt>
                      <dd
                        className={
                          picturedPack ? "round-prizes-bundle" : undefined
                        }
                      >
                        {row.aud > 0 && (
                          <strong>${row.aud.toLocaleString("en-AU")}</strong>
                        )}
                        {picturedPack ? (
                          <>
                            <span
                              className="round-prizes-pack-unit"
                              role="img"
                              aria-label={
                                row.aud > 0 ? `plus ${packLabel}` : packLabel
                              }
                            >
                              <span aria-hidden="true">
                                {row.aud > 0 ? "+ " : ""}
                                {row.packs} ×
                              </span>
                              <FoilPackFace
                                asset={picturedPack}
                                sizes="48px"
                                decorative
                              />
                            </span>
                            <small aria-hidden="true">
                              {group.tier} · {group.cardsPerPack} cards each
                            </small>
                          </>
                        ) : (
                          row.packs > 0 && (
                            <span>
                              {row.aud > 0 ? " + " : ""}
                              {packLabel}
                            </span>
                          )
                        )}
                      </dd>
                    </div>
                  );
                })}
              </dl>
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
