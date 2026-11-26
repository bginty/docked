import type { PublicSport } from "@/core/public-customer";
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
  if (!groups.length)
    return <p>No {sport.toUpperCase()} prizes are scheduled.</p>;
  return (
    <section aria-label="Planned Round 1 prizes">
      <h2>
        {sport.toUpperCase()} {openingPrizeSeason} · Round {openingPrizeRound}
      </h2>
      <p>
        Planned prizes. Entries are closed. Practice results earn no prizes.
      </p>
      {groups.map((group) => (
        <section key={group.format}>
          <h3>{group.format}</h3>
          <dl>
            {group.placements.map((row) => {
              const place =
                row.first === row.last
                  ? ranks[row.first]
                  : `${ranks[row.first]}–${ranks[row.last]}, each`;
              const cash = row.aud
                ? "A$" + row.aud.toLocaleString("en-AU")
                : "";
              const packs = row.packs
                ? `${row.packs} ${group.tier} ${group.cardsPerPack}-card packs`
                : "";
              return (
                <div key={row.first}>
                  <dt>{place}</dt>
                  <dd>{[cash, packs].filter(Boolean).join(" + ")}</dd>
                </div>
              );
            })}
          </dl>
        </section>
      ))}
    </section>
  );
}
