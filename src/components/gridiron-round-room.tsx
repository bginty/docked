"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { boundedFetch } from "@/core/bounded-request";
import {
  displayedPoints,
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
import { TeamFormatSelector } from "./team-format-selector";
import { LeaderboardPeriod, RoundPicker, RoundSummary, RoundTable } from "./round-display";

const kickoff = new Intl.DateTimeFormat("en-AU", {
  timeZone: "Australia/Sydney",
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});
function RoundCard({ player, inspect }: { player: BoardPlayer; inspect?: () => void }) {
  return (
    <button
      type="button"
      className="gr-card"
      style={rarityStyle(player.tier)}
      aria-label={`View ${player.name} card and round stats`}
      aria-haspopup="dialog"
      disabled={!inspect}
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
  const formats: readonly NflMode[] = ["OPEN", "SALARY_CAP"];
  const [week, selectWeek] = useState<number | null>(null);
  const [season, setSeason] = useState(false);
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
        if (selected && data.serverTime) {
          const now = Date.parse(data.serverTime);
          const boundary = [
            Date.parse(selected.opens),
            Date.parse(selected.locks),
            Date.parse(selected.nextKickoff ?? ""),
          ].filter((t) => t > now).sort((a, b) => a - b)[0];
          const liveDelay = !selected.final && now >= Date.parse(selected.locks) ? 60000 : Infinity;
          const delay = Math.min(boundary ? boundary - now + 50 : Infinity, liveDelay);
          if (delay < 2_147_000_000)
            timer = setTimeout(() => retry((n) => n + 1), delay);
        }
      })
      .catch(() => {
        if (!ctl.signal.aborted) setResult({ key, error: true });
      });
    return () => {
      ctl.abort();
      clearTimeout(timer);
    };
  }, [key, mode, week]);
  const active = result?.key === key ? result : undefined;
  const board = active?.data;
  const selected = board?.weeks.find((w) => w.week === board.week);
  const now = Date.parse(board?.serverTime ?? "");
  const locked = !!selected && now >= Date.parse(selected.locks);
  const editable = !!selected && !selected.final && (selected.rolling
    ? !locked || (!!board?.entered && Date.parse(selected.nextKickoff ?? "") > now)
    : !locked && now >= Date.parse(selected.opens));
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
      aria-label={leaderboard ? "American Football leaderboard" : "American Football team"}
    >
      {leaderboard && (
        <header className="gr-banner">
          <p>American Football</p>
          <h1>Leaderboard</h1>
        </header>
      )}
      {leaderboard ? (
        <div
          role="group"
          aria-label="Team format"
          className="gr-switch gr-format"
        >
          {formats.map((m) => (
            <button
              type="button"
              key={m}
              data-format={m}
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
      ) : (
        <TeamFormatSelector mode={mode} onChange={setMode} label="Team format" />
      )}
      {!leaderboard && <h2 className="gr-title">My team</h2>}
      {leaderboard && <LeaderboardPeriod season={season} setSeason={setSeason} />}
      {!active ? (
        <p role="status">Loading rounds…</p>
      ) : active.error ? (
        <p role="alert">
          Couldn’t load American Football scores.{" "}
          <button onClick={() => retry((n) => n + 1)}>Retry</button>
        </p>
      ) : !board || !selected ? (
        <>
          <p>No American Football rounds are published.</p>
          {!leaderboard && <TeamEditor key={mode} sport="nfl" mode={mode} />}
        </>
      ) : (
        <>
          <RoundPicker weeks={board.weeks.map(w => w.week)} week={selected.week}
            selectWeek={selectWeek} stateLabel={stateLabel} season={leaderboard && season} />
          {leaderboard ? (
            <>
              <RoundTable
                rows={(season ? board.seasonRows : board.roundRows) ?? []}
                season={season}
              />
              <Link href="/fantasy/play?sport=nfl">Back to My Team</Link>
            </>
          ) : (
            <>
              {(!editable || locked || mine?.points != null || mineSeason?.rank != null) && (
                <RoundSummary mine={mine} mineSeason={mineSeason} capacity={7}
                  filled={locked && board.players?.length ? board.players.length : undefined} />
              )}
              {locked && !selected.final && board.entered && mine?.points == null && (
                <p className="gr-source-note">Entered – awaiting results</p>
              )}
              {editable ? (
                <>
                  <p className="gr-source-note">{selected.rolling
                    ? "Players lock at their own scheduled kickoff."
                    : <>Locks {kickoff.format(new Date(selected.locks))}</>}</p>
                  <TeamEditor
                    key={mode + "-" + selected.week}
                    sport="nfl"
                    mode={mode}
                    week={selected.week}
                    roundPlayers={board.players} onInspect={inspect}
                    initialSlot={replacement?.week === selected.week && replacement.mode === mode ? replacement.slot : undefined}
                    onInitialSlotOpened={() => setReplacement(null)}
                  />
                </>
              ) : (
                <>
                  {!locked && <p>{board.players?.length ?? 0} / 7 positions filled. Team selection opens {kickoff.format(new Date(selected.opens))}.</p>}
                  {locked && !board.players?.length && <p>You have no saved lineup for Round {selected.week}.</p>}
                  <div className="gr-fieldbar">
                    <strong>Round {selected.week} lineup</strong>
                    <button aria-pressed={list} onClick={() => setList(!list)}>
                      {list ? "Field view" : "List view"}
                    </button>
                  </div>
                  <SevenField
                    list={list}
                    label={`${locked ? "Locked" : "Upcoming"} lineup for Round ${selected.week}`}
                  >
                    {(slot) => {
                      const player = board.players?.find(
                        (p) => p.slot === slot.id,
                      );
                      return player ? (
                        <RoundCard
                          key={selected.week + "-" + mode + "-" + player.name}
                          player={player}
                          inspect={locked ? () => inspect(player.slot) : undefined}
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
          {player && inspected && !leaderboard && (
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
              {!selected.final && " · Provisional until post-game reconciliation"}
            </p>
          )}
          {locked && !selected.final && (
            <button type="button" onClick={() => retry((n) => n + 1)}>
              Refresh scores
            </button>
          )}
          {!leaderboard && editable && (
            <p>
              Empty positions score zero. {selected.rolling ? "Enter before the first kickoff. After that, swap players or fill empty positions until each player’s kickoff. Players without a confirmed time are held at the round opener." : "You can edit your team until the first kickoff."}
            </p>
          )}
        </>
      )}
    </section>
  );
}
