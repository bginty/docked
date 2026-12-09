"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { boundedFetch } from "@/core/bounded-request";
import {
  displayedPoints,
  type BoardRow,
  type GridironBoard,
  type BoardPlayer,
} from "@/core/gridiron-rounds";
import type { NflMode } from "@/core/nfl-seven";
import { rarityStyle } from "@/core/rarity-theme";
import { rarityRule } from "@/core/card-rarity";
import { PlayerJersey } from "./player-jersey";
import { GridironPlayerCard } from "./gridiron-player-card";
import { AdminIcon } from "./admin-icon";
import { SevenField } from "./seven-field";
import { TeamEditor } from "./personal-team";
import "./gridiron-round-room.css";

const kickoff = new Intl.DateTimeFormat("en-AU", {
  timeZone: "Australia/Sydney",
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});
function place(rank?: number | null) {
  if (rank == null) return "—";
  const suffix =
    rank % 100 >= 11 && rank % 100 <= 13
      ? "th"
      : ({ 1: "st", 2: "nd", 3: "rd" }[rank % 10] ?? "th");
  return rank + suffix;
}
function Table({ rows, season }: { rows: BoardRow[]; season: boolean }) {
  if (!rows.length)
    return (
      <p>
        No scores have been published for this {season ? "season" : "round"}.
      </p>
    );
  return (
    <table className="gr-table">
      <thead>
        <tr>
          <th scope="col" aria-label="Rank">#</th>
          <th scope="col">Team</th>
          <th scope="col" aria-label={season ? "Rounds scored" : "Players scored"}>
            {season ? "Rounds" : "Scored"}
          </th>
          <th scope="col">Points</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className={row.mine ? "gr-own" : undefined}>
            <td>
              <span className="gr-place" data-place={row.rank}>
                {row.rank ?? "—"}
              </span>
            </td>
            <th scope="row">
              <span className="gr-team-cell">
                <span className="gr-crest" aria-hidden="true">
                  {row.name.slice(0, 1).toUpperCase()}
                </span>
                <span>
                  {row.name}
                  {row.mine && <small>Your team</small>}
                </span>
              </span>
            </th>
            <td>
              {row.played} / {row.selected}
            </td>
            <td>{displayedPoints(row.points)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
function RoundCard({ player, inspect }: { player: BoardPlayer; inspect: () => void }) {
  return (
    <button
      type="button"
      className="gr-card"
      style={rarityStyle(player.tier)}
      aria-label={`View ${player.name} card and round stats`}
      aria-haspopup="dialog"
      onClick={inspect}
    >
      <span className="gr-tier">
        {rarityRule(player.tier).label} {player.tenths / 10}×
      </span>
      <span className="gr-kit">
        <span>{player.slot}</span>
        <PlayerJersey card={{ sport: "nfl", team: player.team ?? "" }} />
      </span>
      <strong>{player.name}</strong>
      <small>{player.team}</small>
      <b className={player.points === null ? "gr-pending" : undefined}>
        {player.points === null ? "Pending" : displayedPoints(player.points) + " pts"}
      </b>
    </button>
  );
}
export function GridironRoundRoom({ leaderboard }: { leaderboard: boolean }) {
  const [mode, setMode] = useState<NflMode>("SALARY_CAP");
  const [week, selectWeek] = useState<number | null>(null);
  const [season, setSeason] = useState(false);
  const [editingRound, setEditingRound] = useState<string | null>(null);
  const [list, setList] = useState(false);
  const [inspected, inspect] = useState<string | null>(null);
  const [replacement, setReplacement] = useState<{ week: number; slot: string; mode: NflMode } | null>(null);
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    data?: GridironBoard;
    error?: boolean;
  }>();
  const key = [mode, week, attempt].join("-");
  useEffect(() => {
    const ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let refreshOnReturn = false;
    let lastCheck = Date.now();
    const onReturn = () => {
      if (refreshOnReturn && document.visibilityState === "visible" && Date.now() - lastCheck >= 60_000)
        retry(n => n + 1);
    };
    document.addEventListener("visibilitychange", onReturn);
    const query = new URLSearchParams({ mode });
    if (week !== null) query.set("week", String(week));
    void boundedFetch("/api/gridiron-rounds?" + query, {
      cache: "no-store",
      signal: ctl.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const data: GridironBoard = await res.json();
        if (ctl.signal.aborted) return;
        setResult({ key, data });
        const selected = data.weeks.find((w) => w.week === data.week);
        refreshOnReturn = !!selected?.rollingUntil && !selected.final;
        lastCheck = Date.now();
        if (selected && data.serverTime) {
          const now = Date.parse(data.serverTime);
          const boundary = [
            Date.parse(selected.opens),
            Date.parse(selected.locks),
            Date.parse(data.nextPlayerLock ?? ""),
            Date.parse(selected.rollingUntil ?? ""),
          ].filter((t) => t > now).sort((a, b) => a - b)[0];
          if (boundary && boundary - now < 2_147_000_000)
            timer = setTimeout(() => retry((n) => n + 1), boundary - now + 50);
        }
      })
      .catch(() => {
        if (!ctl.signal.aborted) setResult({ key, error: true });
      });
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      ctl.abort();
      clearTimeout(timer);
    };
  }, [key, mode, week]);
  const active = result?.key === key ? result : undefined;
  const board = active?.data;
  const selected = board?.weeks.find((w) => w.week === board.week);
  const index = selected && board ? board.weeks.indexOf(selected) : -1;
  const now = Date.parse(board?.serverTime ?? "");
  const locked = !!selected && now >= Date.parse(selected.locks);
  const editable = board?.canEdit ?? (!!selected && !locked && now >= Date.parse(selected.opens));
  const editKey = mode + "-" + selected?.week;
  const showEditor = editable && (!locked || editingRound === editKey);
  const player = board?.players?.find(p => p.slot === inspected);
  const nextOpen = board?.weeks.find(w => selected && w.week > selected.week && Date.parse(w.opens) <= now && now < Date.parse(w.locks));
  const mine = board?.roundRows?.find((row) => row.mine);
  const mineSeason = board?.seasonRows?.find((row) => row.mine);
  const stateLabel =
    leaderboard && season
      ? board?.seasonProvisional
        ? "Provisional"
        : board?.seasonRows?.length
          ? "Final"
          : "Upcoming"
      : selected?.final
        ? "Final"
        : locked
          ? "Provisional"
          : editable
            ? "Open"
            : "Upcoming";
  return (
    <section
      className="gr-room"
      aria-label={leaderboard ? "Gridiron leaderboard" : "Gridiron team"}
    >
      {leaderboard ? (
        <header className="gr-banner">
          <p>Gridiron</p>
          <h1>Leaderboard</h1>
        </header>
      ) : (
        <h2 className="gr-title">My team</h2>
      )}
      <div
        role="group"
        aria-label="Team format"
        className="gr-switch gr-format"
      >
        {(["OPEN", "SALARY_CAP"] as const).map((m) => (
          <button
            type="button"
            key={m}
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
          >
            <span aria-hidden="true">
              {m === "OPEN" ? "☆" : <AdminIcon name="trophy" />}
            </span>
            {m === "OPEN" ? "All Star" : "Traditional"}
          </button>
        ))}
      </div>
      {leaderboard && (
        <div className="gr-switch" role="group" aria-label="Leaderboard period">
          <button
            type="button"
            aria-pressed={!season}
            onClick={() => setSeason(false)}
          >
            Round
          </button>
          <button
            type="button"
            aria-pressed={season}
            onClick={() => setSeason(true)}
          >
            Season
          </button>
        </div>
      )}
      {!active ? (
        <p role="status">Loading rounds…</p>
      ) : active.error ? (
        <p role="alert">
          Couldn’t load Gridiron scores.{" "}
          <button onClick={() => retry((n) => n + 1)}>Retry</button>
        </p>
      ) : !board || !selected ? (
        <>
          <p>No Gridiron rounds are published.</p>
          {!leaderboard && <TeamEditor key={mode} sport="nfl" mode={mode} />}
        </>
      ) : (
        <>
          <div className="gr-round">
            <div className="gr-picker">
              <button
                aria-label="Previous round"
                disabled={index <= 0}
                onClick={() => selectWeek(board.weeks[index - 1].week)}
              >
                ‹
              </button>
              <select
                aria-label={season ? "Season through round" : "Select round"}
                value={selected.week}
                onChange={(e) => selectWeek(Number(e.target.value))}
              >
                {board.weeks.map((w) => (
                  <option key={w.week} value={w.week}>
                    {leaderboard && season ? "Through round" : "Round"} {w.week}
                  </option>
                ))}
              </select>
              <button
                aria-label="Next round"
                disabled={index >= board.weeks.length - 1}
                onClick={() => selectWeek(board.weeks[index + 1].week)}
              >
                ›
              </button>
            </div>
            <span className="gr-status" data-state={stateLabel}>
              {stateLabel}
            </span>
          </div>
          {leaderboard ? (
            <>
              <Table
                rows={(season ? board.seasonRows : board.roundRows) ?? []}
                season={season}
              />
              <Link href="/fantasy/play?sport=nfl">Back to My Team</Link>
            </>
          ) : (
            <>
              <div className="gr-summary">
                <div className="gr-total">
                  <strong>{displayedPoints(mine?.points)}</strong>
                  <small>Round points</small>
                </div>
                <div>
                  <strong>{place(mine?.rank)}</strong>
                  <small>Round rank</small>
                </div>
                <div>
                  <strong>{place(mineSeason?.rank)}</strong>
                  <small>Season rank</small>
                </div>
                {locked && !!board.players?.length && (
                  <p className="gr-progress">
                    <span>
                      <AdminIcon name="users" />
                      <b>
                        {mine?.played ?? 0} / {board.players.length}
                      </b>{" "}
                      players scored
                    </span>
                    <span>
                      <AdminIcon name="cards" />
                      <b>{board.players.length} / 7</b> filled
                    </span>
                  </p>
                )}
              </div>
              {locked && editable && (
                <button type="button" aria-expanded={showEditor} onClick={() => {
                  setEditingRound(showEditor ? null : editKey);
                  if (showEditor) retry(n => n + 1);
                }}>
                  {showEditor ? "View round scores" : "Edit unstarted players"}
                </button>
              )}
              {showEditor ? (
                <>
                  <p>{locked ? "Players lock at their own kickoff." :
                    (selected.rollingUntil ? "Entries close " : "Locks ") + kickoff.format(new Date(selected.locks))}</p>
                  <TeamEditor
                    key={mode + "-" + selected.week}
                    sport="nfl"
                    mode={mode}
                    week={selected.week}
                    initialSlot={replacement?.week === selected.week && replacement.mode === mode ? replacement.slot : undefined}
                    onInitialSlotOpened={() => setReplacement(null)}
                  />
                </>
              ) : !locked && board.editsPaused ? (
                <p>Team edits are temporarily paused.</p>
              ) : !locked ? (
                <p>
                  Team selection opens{" "}
                  {kickoff.format(new Date(selected.opens))}.
                </p>
              ) : !board.players?.length ? (
                <p>You have no saved lineup for Round {selected.week}.</p>
              ) : (
                <>
                  <div className="gr-fieldbar">
                    <strong>Round {selected.week} lineup</strong>
                    <button aria-pressed={list} onClick={() => setList(!list)}>
                      {list ? "Field view" : "List view"}
                    </button>
                  </div>
                  <SevenField
                    list={list}
                    label={`Locked lineup for Round ${selected.week}`}
                  >
                    {(slot) => {
                      const player = board.players?.find(
                        (p) => p.slot === slot.id,
                      );
                      return player ? (
                        <RoundCard
                          key={selected.week + "-" + mode + "-" + player.name}
                          player={player}
                          inspect={() => inspect(player.slot)}
                        />
                      ) : (
                        <div className="gr-empty">
                          <small>{slot.id}</small>
                          <span>Empty</span>
                        </div>
                      );
                    }}
                  </SevenField>
                </>
              )}
            </>
          )}
          {locked && player && inspected && !leaderboard && (
            <GridironPlayerCard key={`${mode}-${selected.week}-${inspected}`} player={player} week={selected.week} mode={mode}
              onClose={() => inspect(null)} replacement={nextOpen ? { week: nextOpen.week, choose: () => {
                setReplacement({ week: nextOpen.week, slot: player.slot, mode });
                inspect(null);
                selectWeek(nextOpen.week);
              } } : undefined} />
          )}
          {locked && board.postgame && (
            <p className="gr-source-note">
              {board.postgame.completed} of {board.postgame.total} games final ·
              Updated {kickoff.format(new Date(board.postgame.checked))}
            </p>
          )}
          {locked && !selected.final && (
            <button type="button" onClick={() => retry((n) => n + 1)}>
              Refresh scores
            </button>
          )}
        </>
      )}
    </section>
  );
}
