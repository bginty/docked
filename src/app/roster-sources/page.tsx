import { productName } from "@/brand/customer-brand";
import Link from "next/link";
export const metadata = {
  title: `Roster sources | ${productName}`,
  robots: { index: false, follow: false },
};
export default function RosterSources() {
  return (
    <main className="page-shell">
      <h1>Player data sources</h1>
      <section id="season-averages">
        <h2>2026 American Football averages through Week 11</h2>
        <p>
          {productName} calculates full-PPR base points per regular-season appearance
          for quarterbacks, running backs, wide receivers and tight ends.
          Scoreless appearances count. Playoff games and card rarity multipliers
          are excluded. An unavailable average means we have no verified figure
          for that player.
        </p>
        <p>
          The snapshot covers all 163 completed games through Week 11. Player
          statistics and schedules from{" "}
          <a href="https://github.com/nflverse/nflverse-data/releases/tag/stats_player">
            nflverse
          </a>{" "}
          under{" "}
          <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.
          Appearances include players with game statistics and players who
          recorded an offensive, defensive or special-teams snap in{" "}
          <a href="https://nflreadr.nflverse.com/reference/load_snap_counts.html">
            Pro Football Reference snap counts via nflverse
          </a>
          . {productName} combined the data and calculated the season averages.
          Download the{" "}
          <a href="/data/season-averages/nfl-2026.csv">2026 averages</a>. The{" "}
          <a href="/data/season-averages/nfl-2025.csv">2025 adaptation</a>{" "}
          includes FTN Data via nflverse and remains available under{" "}
          <a href="https://creativecommons.org/licenses/by-sa/4.0/">
            CC BY-SA 4.0
          </a>
          .
        </p>
      </section>
      <section>
        <h2>2026 Aussie Rules and Rugby League season averages</h2>
        <p>
          Aussie Rules card averages use AFL Fantasy Classic scoring. A kick earns 3
          points, a handball 2, a mark 3, a tackle 4 and a goal 6. A behind,
          hitout or free kick for earns 1 point. A free kick against costs 3.
          {productName} divides the home-and-away total by the player’s appearances,
          excluding all 11 finals, and rounds to two decimal places. Card rarity
          does not affect this average.{" "}
          <a href="https://afltables.com/afl/stats/2026a.html">AFL Tables player totals</a>
          {" · "}
          <a href="https://www.afl.com.au/news/1464392/afl-fantasy-for-dummies-how-to-play-scoring-system-more">AFL Fantasy scoring</a>
        </p>
        <p>
          Rugby League cards show NRL Fantasy points per regular-season appearance in
          rounds 1–27. Per-game statistics use the same appearances.
          <a href="https://fantasy.nrl.com/help/guidelines">
            {" "}
            NRL Fantasy scoring
          </a>
          {" · "}
          <a href="https://github.com/tspen/nrl-fantasy-player-data/tree/c7ded5241e462ea8298ed9d49febe328b30c925a">
            2026 score archive
          </a>
          {" · "}
          <a href="https://www.nrl.com/draw/?competition=111&amp;season=2026">
            NRL match centres
          </a>
        </p>
      </section>
      <h2>Real-player beta rosters</h2>
      <p>
        NBA, Aussie Rules and Rugby League beta cards use real player names, teams and positions
        checked against Wikipedia roster lists and player profiles on 23 October
        2026 (Sydney time). Conflicting teams, unsupported positions and
        unresolved identities are excluded.
      </p>
      <p>
        This is a dated roster snapshot for private testing. It does not confirm
        match selection, injury status or a commercial player-card licence. Test
        inventory and serials are separate from permanent collectibles. Real
        game statistics are not connected.
      </p>
      <p>
        Wikipedia contributors provide the roster facts under{" "}
        <a href="https://creativecommons.org/licenses/by-sa/4.0/">
          Creative Commons Attribution–ShareAlike 4.0
        </a>
        . {productName} has selected facts, normalised club aliases and mapped
        supported positions. The adapted dataset is available under the same
        licence, with source links, revisions and verification timestamps for
        every player.
      </p>
      <p>
        <a
          href="/data/rosters/wikimedia-roster-beta-2026-10-23-v1.json"
          download
        >
          Download the attributed roster dataset
        </a>
      </p>
      <ul>
        <li>NBA: 517 players across 30 teams.</li>
        <li>Aussie Rules: 545 players across 18 clubs.</li>
        <li>Rugby League: 337 players across 17 clubs.</li>
      </ul>
      <p>
        Jersey numbers are shown only where the roster and player profile agree:
        517 NBA and 542 Aussie Rules players. Unresolved numbers remain blank. Rugby League has no
        permanent jersey numbers in this snapshot.{" "}
        <a href="/data/rosters/jersey-evidence-2026-10-23.json" download>
          Download jersey-number evidence and attribution
        </a>
      </p>
      <p>
        Rugby League uses the existing provisional beta positions. Players verified only
        as hookers are excluded because that format has no approved dedicated
        hooker slot. Three Rugby League clubs use their latest retained 2026 squad
        revision, checked against current player profiles; next-season transfers
        are not treated as current membership.
      </p>
      <p>
        Card frames and generic uniform illustrations are {productName} designs. No
        Wikipedia images, team logos or player photographs are used. Neither the
        leagues nor Wikipedia endorse this beta.
      </p>
      <Link className="button" href="/fantasy/cards">
        Back to Cards
      </Link>
    </main>
  );
}
