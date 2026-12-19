"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  australianBoard,
  australianSeason,
  australianWeeks,
  type AustralianSport,
  type Participant,
} from "@/core/australian-rounds";
import type { CompetitionMode } from "@/core/competition-display";
import type { StandingRound } from "@/core/standings";
import { sportDisplayName } from "@/core/customer-sports";
import { LeaderboardPeriod, RoundPicker, RoundTable } from "./round-display";
import { TeamFormatSelector } from "./team-format-selector";

// Remember only the selected view in this tab, never the member or their team.
export function useAustralianSelection(
  sport: AustralianSport,
  rounds: StandingRound[],
) {
  const weeks = australianWeeks[sport];
  const storageKey = "play-" + australianSeason + "-" + sport;
  const [mode, setMode] = useState<CompetitionMode>("SALARY_CAP");
  const [selected, setSelected] = useState<number | null>(null);
  useEffect(() => {
    try {
      const value = sessionStorage.getItem(storageKey);
      if (!value) return;
      const [format, round] = value.split(":");
      if (
        format === "OPEN" ||
        format === "CORE_ONLY" ||
        format === "SALARY_CAP"
      )
        setMode(format);
      if (weeks.includes(Number(round))) setSelected(Number(round));
    } catch {
      /* Storage may be disabled in a webview. */
    }
  }, [storageKey, weeks]);
  const latest = rounds.reduce(
    (result, r) =>
      r.visible &&
      r.sport === sport &&
      r.season === australianSeason &&
      r.mode === mode &&
      weeks.includes(r.week) &&
      (r.finalised ||
        (r.closesAt && Date.parse(r.closesAt) <= (r.serverTime ?? 0)))
        ? Math.max(result, r.week + Number(r.finalised))
        : result,
    1,
  );
  const week = selected ?? Math.min(weeks.length, latest);
  function update(format: CompetitionMode, round: number) {
    if (!weeks.includes(round)) return;
    setMode(format);
    setSelected(round);
    try {
      sessionStorage.setItem(storageKey, format + ":" + round);
    } catch {
      /* In-memory selection still works. */
    }
  }
  return {
    mode,
    week,
    weeks,
    changeMode: (m: CompetitionMode) => update(m, week),
    selectWeek: (w: number) => update(mode, w),
  };
}

export function AustralianLeaderboard({
  sport,
  rounds,
  participants,
  refresh,
  busy,
  refreshing,
  failed,
}: {
  sport: AustralianSport;
  rounds: StandingRound[];
  participants: Participant[];
  refresh: () => void;
  busy: boolean;
  refreshing: boolean;
  failed: boolean;
}) {
  const [season, setSeason] = useState(false);
  const { mode, weeks, week, selectWeek, changeMode } = useAustralianSelection(
    sport,
    rounds,
  );
  const board = australianBoard(sport, mode, week, rounds, participants);
  const rows = season ? board.seasonRows : board.roundRows;
  const status =
    season && board.included && board.status === "Upcoming"
      ? "Provisional"
      : board.status;
  const name = sportDisplayName(sport);
  return (
    <section className="gr-room au-room" aria-label={name + " leaderboard"}>
      <header className="gr-banner" data-sport={sport}>
        <p>{name}</p>
        <h1>Leaderboard</h1>
      </header>
      <TeamFormatSelector
        mode={mode}
        onChange={changeMode}
        label="Team format"
        labelledBy={null}
        onCore={() => changeMode("CORE_ONLY")}
      />
      <LeaderboardPeriod season={season} setSeason={setSeason} />
      <RoundPicker
        compact
        weeks={weeks}
        week={week}
        selectWeek={selectWeek}
        season={season}
        stateLabel={busy ? "—" : status}
      />
      {!busy && failed && (
        <p role="alert">Couldn’t refresh rankings. Showing the last available results.</p>
      )}
      {busy && failed ? (
        <p role="alert">
          Couldn’t load rankings. <button onClick={refresh} disabled={refreshing}>Retry</button>
        </p>
      ) : busy ? (
        <p role="status">Loading rankings…</p>
      ) : rows.length ? (
        <>
          <RoundTable rows={rows} season={season} />
          <p className="gr-source-note">
            {season
              ? "Season totals include finalised rounds only."
              : !board.locked
                ? "Teams appear after the first pick. Points and ranks follow published results."
                : board.status === "Final"
                  ? "Final results"
                  : "Scores may change until the round is final."}
          </p>
        </>
      ) : (
        <p>
          {board.locked
            ? "No published results for this selection."
            : "No teams yet. Add a player in My team to appear here."}
        </p>
      )}
      <Link href={"/fantasy/play?sport=" + sport}>Back to my team</Link>
      {!(busy && failed) && (
        <button type="button" disabled={busy || refreshing} onClick={refresh}>
          {refreshing && !busy ? "Refreshing…" : "Refresh scores"}
        </button>
      )}
    </section>
  );
}
