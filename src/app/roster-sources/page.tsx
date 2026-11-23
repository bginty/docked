import Link from "next/link";
export const metadata = {
  title: "Roster sources | Docked",
  robots: { index: false, follow: false },
};
export default function RosterSources() {
  return (
    <main className="page-shell">
      <h1>Player data sources</h1>
      <section id="season-averages">
        <h2>2025 NFL season averages</h2>
        <p>
          Docked calculates full-PPR base points per regular-season appearance
          for quarterbacks, running backs, wide receivers and tight ends.
          Scoreless appearances count. Playoff games and card rarity multipliers
          are excluded. An unavailable average means we have no verified figure
          for that player.
        </p>
        <p>
          Player statistics from{" "}
          <a href="https://github.com/nflverse/nflverse-data/releases/tag/stats_player">
            nflverse
          </a>{" "}
          under{" "}
          <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.
          Participation from{" "}
          <a href="https://github.com/nflverse/nflverse-data/releases/tag/pbp_participation">
            FTN Data via nflverse
          </a>
          . Docked combined the data and calculated the season averages.
          Download the{" "}
          <a href="/data/season-averages/nfl-2025.csv">adapted data</a>,
          licensed under{" "}
          <a href="https://creativecommons.org/licenses/by-sa/4.0/">
            CC BY-SA 4.0
          </a>
          .
        </p>
      </section>
      <section>
        <h2>2025 AFL and NRL season averages</h2>
        <p>
          AFL cards show Docked base points per home-and-away appearance. Docked
          applies its event weights to season totals after subtracting finals.
          <a href="https://afltables.com/afl/stats/2025a.html">
            {" "}
            AFL Tables player totals
          </a>
        </p>
        <p>
          NRL cards show NRL Fantasy points per regular-season appearance in
          rounds 1–27. Per-game statistics use the same appearances.
          <a href="https://fantasy.nrl.com/help/guidelines">
            {" "}
            NRL Fantasy scoring
          </a>
          {" · "}
          <a href="https://github.com/tspen/nrl-fantasy-player-data/tree/fae5a0b34f9edd6cf046cd79ca7e0ec8d3e2e375">
            2025 score archive
          </a>
          {" · "}
          <a href="https://github.com/DanielTomaro13/NRL-Modelling/tree/ed2ebbfb63a8bae133f62aa5840b2c92bed5f98b">
            Match statistics archive
          </a>
          {" · "}
          <a href="https://footystatistics.com/">Footy Statistics</a>
        </p>
      </section>
      <h2>Real-player beta rosters</h2>
      <p>
        NBA, AFL and NRL beta cards use real player names, teams and positions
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
        . Docked has selected facts, normalised club aliases and mapped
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
        <li>AFL: 545 players across 18 clubs.</li>
        <li>NRL: 337 players across 17 clubs.</li>
      </ul>
      <p>
        Jersey numbers are shown only where the roster and player profile agree:
        517 NBA and 542 AFL players. Unresolved numbers remain blank. NRL has no
        permanent jersey numbers in this snapshot.{" "}
        <a href="/data/rosters/jersey-evidence-2026-10-23.json" download>
          Download jersey-number evidence and attribution
        </a>
      </p>
      <p>
        NRL uses the existing provisional beta positions. Players verified only
        as hookers are excluded because that format has no approved dedicated
        hooker slot. Three NRL clubs use their latest retained 2026 squad
        revision, checked against current player profiles; next-season transfers
        are not treated as current membership.
      </p>
      <p>
        Card frames and generic uniform illustrations are Docked designs. No
        Wikipedia images, team logos or player photographs are used. Neither the
        leagues nor Wikipedia endorse this beta.
      </p>
      <Link className="button" href="/fantasy/cards">
        Back to Cards
      </Link>
    </main>
  );
}
