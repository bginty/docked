"use client";

import { useState } from "react";
import { FoilPackFace } from "./foil-pack-face";
import { sportDisplayName } from "@/core/customer-sports";
import Link from "next/link";
import type { PublicSport } from "@/core/public-customer";
import { finishedFoilPack } from "@/core/foil-pack-artwork";
import { AppIcon } from "./app-icon";
import {
  americanFootballPrizes,
  openingPrizeSeason,
  openingPrizeRound,
  prizesForPeriod,
} from "@/core/opening-round-prizes";

const ranks = ["", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th"];
const periods = [
  { id: "opening", label: `Round ${openingPrizeRound}`, heading: `Round ${openingPrizeRound}` },
  { id: "weekly", label: "Weekly", heading: "Weekly prizes" },
  { id: "season", label: "Season", heading: "Season champions" },
] as const;

function PrizePack({ sport, tier, count, packs, plus, showLabel }: {
  sport: PublicSport;
  tier: "Premium" | "Standard";
  count: number;
  packs: number;
  plus: boolean;
  showLabel: boolean;
}) {
  const asset = finishedFoilPack({ name: tier, sport, premium: tier === "Premium", count });
  const label = `${packs} ${tier} ${count}-card ${packs === 1 ? "pack" : "packs"}`;
  if (!asset) return <span>{plus ? " + " : ""}{label}</span>;
  return (
    <span className="round-prizes-pack-unit" role="img"
      aria-label={plus ? `plus ${label}` : label} data-pack={tier}>
      <span aria-hidden="true">{plus ? "+ " : ""}{packs} ×</span>
      <FoilPackFace asset={asset} sizes="48px" decorative />
      {showLabel && (
        <span className="round-prizes-pack-label" aria-hidden="true">
          {tier}<small>{count}-card {packs === 1 ? "pack" : "packs"}</small>
        </span>
      )}
    </span>
  );
}

export function OpeningRoundPrizes({ sport }: { sport: PublicSport }) {
  const [period, setPeriod] = useState<(typeof periods)[number]>(periods[0]);
  const nfl = sport === "nfl" ? americanFootballPrizes : null;
  const groups = nfl?.groups ?? prizesForPeriod(sport, openingPrizeSeason, period.id);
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
    <section className="round-prizes" data-sport={sport} aria-labelledby="round-prizes-title">
      <header className="round-prizes-hero" data-sport={sport}>
        <h1 id="round-prizes-title" aria-label={`${league} prizes`}>
          <span>{league}</span> <strong>Prizes</strong>
        </h1>
      </header>
      {!nfl && <div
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
      </div>}
      <div className="round-prizes-intro">
        <h2 aria-live="polite" aria-atomic="true">
          {nfl ? `Week ${nfl.week} · ${nfl.season}` : `${league} ${openingPrizeSeason} · ${period.heading}`}
        </h2>
        {!nfl && <p>
          <span className="round-prizes-info" aria-hidden="true">
            i
          </span>
          Planned prizes. Entries are closed. Practice results earn no prizes.
        </p>}
      </div>
      <div className="round-prizes-formats">
        {groups.map((group) => {
          const premium = group.tier === "Premium";
          const core = group.format === "Core";
          return (
            <section
              className="round-prizes-card"
              data-tier={core ? "Core" : group.tier}
              key={group.format}
            >
              <h3>
                <AppIcon name={core ? "cards" : premium ? "points" : "trophy"} size={25} />
                {group.format}
              </h3>
              <dl className="round-prizes-card-body">
                {group.placements.map((row) => {
                  const tier = row.tier ?? group.tier;
                  const count = row.cardsPerPack ?? group.cardsPerPack;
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
                      <dd className={row.packs > 0 ? "round-prizes-bundle" : undefined}>
                        {row.aud > 0 && (
                          <strong>${row.aud.toLocaleString("en-AU")}</strong>
                        )}
                        {row.bonus && (
                          <PrizePack sport={sport} tier={row.bonus.tier} count={row.bonus.cardsPerPack}
                            packs={row.bonus.packs} plus={row.aud > 0} showLabel />
                        )}
                        {row.packs > 0 && (
                          <PrizePack sport={sport} tier={tier} count={count}
                            packs={row.packs} plus={row.aud > 0 || !!row.bonus} showLabel={!!nfl} />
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
