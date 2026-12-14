"use client";
import { productName } from "../brand/customer-brand";
import { sportDisplayName } from "@/core/customer-sports";
import { useId, useState } from "react";
import Link from "next/link";
import type {
  PlayerHistory,
  PlayerGameHistory,
} from "@/core/player-card-history";
import { formatBasePoints } from "@/core/card-score-display";
import { nflPostgameWeights } from "@/core/nfl-postgame-policy";
import { historyScoringLabel } from "@/core/scoring-context";
import { competitionRoundWord } from "@/core/competition-display";
import {
  compactColumns,
  historyGameRows,
  historyTotal,
  statCategories,
  gameScoreStatus,
  type StatCategory,
} from "@/core/player-statistics";

export function HistorySummary({ history }: { history: PlayerHistory }) {
  return (
    <dl className="statistics-summary">
      <div>
        <dt>Total base</dt>
        <dd>{formatBasePoints(historyTotal(history))}</dd>
      </div>
      <div>
        <dt>Avg base</dt>
        <dd>{formatBasePoints(history.averageBase)}</dd>
      </div>
      <div>
        <dt>Games played</dt>
        <dd>{history.played}</dd>
      </div>
    </dl>
  );
}
function CategoryTabs({
  categories,
  selected,
  onChange,
  panel,
}: {
  categories: StatCategory[];
  selected: string;
  onChange: (id: string) => void;
  panel: string;
}) {
  return (
    <div
      className="statistics-tabs"
      role="tablist"
      aria-label="Statistic category"
    >
      {categories.map((c, i) => (
        <button
          type="button"
          role="tab"
          key={c.id}
          id={`${panel}-${c.id}`}
          aria-selected={selected === c.id}
          aria-controls={panel}
          tabIndex={selected === c.id ? 0 : -1}
          onClick={() => onChange(c.id)}
          onKeyDown={(e) => {
            const next =
              e.key === "ArrowRight"
                ? (i + 1) % categories.length
                : e.key === "ArrowLeft"
                  ? (i + categories.length - 1) % categories.length
                  : e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? categories.length - 1
                      : -1;
            if (next < 0) return;
            e.preventDefault();
            onChange(categories[next].id);
            document.getElementById(`${panel}-${categories[next].id}`)?.focus();
          }}
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}
function GameTable({
  history,
  category,
  compact,
  onGame,
  sport,
}: {
  history: PlayerHistory;
  category: StatCategory;
  compact: boolean;
  onGame: (game: PlayerGameHistory) => void;
  sport: string;
}) {
  const rows = historyGameRows(history),
    shown = compact ? rows.slice(0, 3) : rows;
  const columns = compact ? compactColumns(category) : category.columns;
  const roundWord = competitionRoundWord(sport);
  return (
    <div className="statistics-table-wrap">
      <table className="statistics-table">
        <caption className="sr-only">
          {category.label} game log. FPTS are base player points without rarity
          adjustment. A dash means unavailable, not zero.
        </caption>
        <thead>
          <tr>
            <th scope="col">
              <abbr title={roundWord}>
                {roundWord === "Week" ? "WK" : "RD"}
              </abbr>
            </th>
            <th scope="col">
              <abbr title="Opponent">OPP</abbr>
            </th>
            <th scope="col" className="statistics-fpts">
              <abbr title="Base fantasy points before card multipliers">
                BASE
              </abbr>
            </th>
            {columns.map((c) => (
              <th scope="col" key={c.key}>
                <abbr title={c.title}>{c.label}</abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((game) => (
            <tr key={game.id}>
              <th scope="row">
                {compact ? (
                  game.week
                ) : (
                  <button
                    type="button"
                    className="statistics-game-link"
                    onClick={() => onGame(game)}
                    aria-label={`View ${roundWord.toLowerCase()} ${game.week} game details`}
                  >
                    {game.week}
                  </button>
                )}
              </th>
              <td>
                <span
                  className="statistics-opponent"
                  title={
                    game.opponent
                      ? `${game.venue === "away" ? "Away at" : "Against"} ${game.opponent}`
                      : "Opponent unavailable"
                  }
                >
                  {game.venue === "away" ? "@" : ""}
                  {game.opponent ?? "—"}
                </span>
              </td>
              <td
                className="statistics-fpts"
                title={`${game.scoringStatus}${game.incomplete ? " · Coverage incomplete" : ""}`}
              >
                <strong>
                  {formatBasePoints(game.base)}
                  {["Calculated", "Provisional"].includes(
                    gameScoreStatus(game),
                  ) && <sup aria-label="Corrections possible">*</sup>}
                </strong>
                {game.incomplete ||
                !["Calculated", "Provisional", "Final"].includes(
                  gameScoreStatus(game),
                ) ? (
                  <small>
                    {game.incomplete ? "Partial" : gameScoreStatus(game)}
                  </small>
                ) : null}
              </td>
              {columns.map((c) => (
                <td key={c.key}>{game.values[c.key] ?? "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && (
        <p className="statistics-empty">No published games yet.</p>
      )}
    </div>
  );
}
/** Shared card and full-sheet renderer. Scores are supplied by the server. */
export function PlayerStatistics({
  history,
  name,
  position,
  sport,
  compact = false,
  category: requested,
  categoryChange,
  seasonChange,
  onExpand,
}: {
  history: PlayerHistory;
  name: string;
  position: string;
  sport: string;
  compact?: boolean;
  category: string;
  categoryChange: (id: string) => void;
  seasonChange: (season: string) => void;
  onExpand?: () => void;
}) {
  const categories = statCategories(sport, position),
    category = categories.find((c) => c.id === requested) ?? categories[0];
  const panel = useId();
  const [gameId, setGameId] = useState<string | null>(null);
  const roundWord = competitionRoundWord(sport);
  const game = historyGameRows(history).find((g) => g.id === gameId);
  const partial = (history.feed?.complete ?? history.complete) === false;
  const coverageIncomplete = history.games?.some((g) => g.incomplete);
  return (
    <section
      className={`player-statistics ${compact ? "statistics-compact" : "statistics-expanded"}`}
      aria-label={`${name} player statistics`}
    >
      <div className="statistics-season">
        <span>
          {sport === "football" ? "EPL" : sportDisplayName(sport)} · {position}
        </span>
        <label>
          <span className="sr-only">Season</span>
          <select
            aria-label="Season"
            value={history.season ?? ""}
            disabled={history.seasons.length < 2}
            onChange={(e) => {
              setGameId(null);
              seasonChange(e.target.value);
            }}
          >
            {!history.seasons.length && <option value="">No season</option>}
            {history.seasons.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </div>
      <HistorySummary history={history} />
      {["afl", "nrl"].includes(sport) && !history.played && (
        <p className="statistics-context">
          Verified player-game statistics are not yet available.
        </p>
      )}
      <p className="statistics-context">
        {historyScoringLabel(history.scoringVersion ?? history.feed?.version)}
      </p>
      {(partial || coverageIncomplete || history.feed?.stale) && (
        <p className="statistics-context" role="status">
          {partial || coverageIncomplete
            ? "Partial statistics"
            : "Update pending"}
        </p>
      )}
      {category ? (
        <>
          <CategoryTabs
            categories={categories}
            selected={category.id}
            onChange={categoryChange}
            panel={panel}
          />
          <div
            id={panel}
            role="tabpanel"
            aria-labelledby={`${panel}-${category.id}`}
          >
            <GameTable
              history={history}
              category={category}
              compact={compact}
              sport={sport}
              onGame={(g) => setGameId(g.id)}
            />
          </div>
        </>
      ) : (
        <p className="statistics-empty">
          Statistics for this sport are not available.
        </p>
      )}
      {compact ? (
        <>
          <button
            type="button"
            className="statistics-expand"
            onClick={onExpand}
          >
            View Full Game Log <span aria-hidden="true">↗</span>
          </button>
        </>
      ) : (
        <>
          {game && (
            <section
              className="statistics-game-detail"
              aria-label={`${roundWord} ${game.week} details`}
            >
              <div>
                <h3>
                  {roundWord} {game.week}
                  {game.opponent ? ` · ${game.opponent}` : ""}
                </h3>
                <button type="button" onClick={() => setGameId(null)}>
                  Close game details
                </button>
              </div>
              <p>
                {game.kickoff
                  ? new Date(game.kickoff).toLocaleDateString(undefined, {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })
                  : "Date unavailable"}{" "}
                · {game.gameStatus} · {game.scoringStatus}
              </p>
              <p>
                <strong>{formatBasePoints(game.base)} FPTS</strong>
                {game.incomplete ? " · Game coverage incomplete" : ""}
              </p>
              {game.missing.length > 0 && (
                <p>
                  Unconfirmed:{" "}
                  {game.missing.map((k) => k.replaceAll("_", " ")).join(", ")}.
                </p>
              )}
              {game.parts.length > 0 && (
                <dl className="statistics-breakdown">
                  {game.parts
                    .filter((p) => p.quantity !== 0)
                    .map((p) => (
                      <div key={p.statistic}>
                        <dt>
                          {p.statistic.replaceAll("_", " ")} × {p.quantity}
                        </dt>
                        <dd>{formatBasePoints(p.centipoints)} FPTS</dd>
                      </div>
                    ))}
                </dl>
              )}
              <details className="statistics-info">
                <summary>All game statistics</summary>
                <dl className="statistics-breakdown">
                  {Object.entries(game.values).map(([key, value]) => (
                    <div key={key}>
                      <dt>{statLabel(key)}</dt>
                      <dd>{value ?? "—"}</dd>
                    </div>
                  ))}
                </dl>
                {!Object.keys(game.values).length && (
                  <p>No statistics available.</p>
                )}
              </details>
              {game.revision > 1 && (
                <p>Corrected statistics · Update {game.revision}</p>
              )}
            </section>
          )}
          <StatisticsInformation history={history} sport={sport} />
          {["afl", "nrl"].includes(sport) && (
            <Link href={`/fantasy/history?sport=${sport}`}>
              2026 league match results
            </Link>
          )}
        </>
      )}
    </section>
  );
}

function statLabel(key: string) {
  return key.replaceAll("_", " ").replace(/([a-z])([A-Z])/g, "$1 $2");
}

function StatisticsInformation({
  history,
  sport,
}: {
  history: PlayerHistory;
  sport: string;
}) {
  return (
    <footer className="statistics-information">
      <details className="statistics-info">
        <summary>Rules &amp; Scoring</summary>
        <p>
          Player points are shown before card bonuses. Competition scores follow
          that competition’s rules.
        </p>
        {history.feed && (
          <>
            <p>Full-PPR · 1 point per reception.</p>
            <dl className="statistics-breakdown">
              {Object.entries(nflPostgameWeights).map(([stat, points]) => (
                <div key={stat}>
                  <dt>{statLabel(stat)}</dt>
                  <dd>{formatBasePoints(points)} FPTS</dd>
                </div>
              ))}
            </dl>
          </>
        )}
        {sport.toLowerCase() === "nfl" && (
          <a href={`/fantasy/scoring/how-it-works?sport=${sport}`}>
            Competition scoring rules ↗
          </a>
        )}
        <p>Select a week to see its scoring breakdown.</p>
      </details>
      <details className="statistics-info">
        <summary>
          About Statistics{history.feed ? " · Data attribution" : ""}
        </summary>
        <p>— Unavailable · 0 Verified zero · * May change.</p>
        <p>Totals and averages include scored appearances only.</p>
        {history.feed && (
          <p>
            Statistics:{" "}
            <a
              href="https://github.com/nflverse/nflverse-data"
              target="_blank"
              rel="noreferrer"
            >
              nflverse
            </a>{" "}
            ·{" "}
            <a
              href="https://creativecommons.org/licenses/by/4.0/"
              target="_blank"
              rel="noreferrer"
            >
              CC BY 4.0
            </a>
            . Fantasy points calculated by {productName}.
          </p>
        )}
      </details>
    </footer>
  );
}
