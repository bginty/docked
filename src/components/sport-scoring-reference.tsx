"use client";
import { sportDisplayName } from "@/core/customer-sports";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useSport } from "./sport-context";
import { boundedFetch } from "@/core/bounded-request";
import { isCustomerSport, type CustomerSport } from "@/core/customer-sports";
import { scoringRows, scoringStatLabel } from "@/core/scoring-release";
import { rarities, rarityPoints, rarityRule } from "@/core/card-rarity";
import { formatBasePoints } from "@/core/card-score-display";
import { points } from "@/core/scoring-v1";
import {
  sportReferenceRules,
  type SportScoringHistory as SportScoringHistoryData,
} from "@/core/sport-scoring-history";

export function SportScoringReference() {
  const { sport, ready } = useSport();
  const selected = isCustomerSport(sport) ? sport : "nfl";
  return (
    <section className="sport-scoring-reference">
      {ready ? (
        <SportScoringHistory key={selected} sport={selected} />
      ) : (
        <p role="status">Loading scoring…</p>
      )}
    </section>
  );
}

export function SportScoringHistory({ sport }: { sport: CustomerSport }) {
  const [data, setData] = useState<SportScoringHistoryData | null>(null);
  const [filters, setFilters] = useState({
    season: "",
    round: "",
    search: "",
    page: 0,
  });
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const params = new URLSearchParams({
      sport,
      search: filters.search,
      page: String(filters.page),
    });
    if (filters.season) params.set("season", filters.season);
    if (filters.round) params.set("round", filters.round);
    void boundedFetch(`/api/fantasy/scoring-history?${params}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok)
          throw Error("Player statistics could not be loaded. Please retry.");
        const next = (await response.json()) as SportScoringHistoryData;
        if (next.sport !== sport) throw Error("Sport changed. Please retry.");
        if (!controller.signal.aborted) setData(next);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) {
          setData(null);
          setError(reason.message);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [sport, filters, attempt]);
  const reset = (next: Partial<typeof filters>) =>
    setFilters((old) => ({ ...old, ...next, page: 0 }));
  const rules = data?.rules ?? sportReferenceRules(sport);
  const exampleBase = 2090;
  const legendary = rarityRule("LEGENDARY");
  return (
    <>
      <header className="sport-scoring-header">
        <div>
          <h1>{sportDisplayName(sport)} Scoring</h1>
          <p>{sport === "nfl" ? "Full PPR" : "Event scoring"}</p>
        </div>
        <Link
          className="button button-secondary"
          href={`/fantasy/play?sport=${sport}`}
        >
          Back to Play
        </Link>
      </header>
      <section className="sport-scoring-panel scoring-explainer">
        <h2>How your score works</h2>
        <p>
          Start with the player’s real match statistics. The table below tells
          you how many base points each stat earns or costs.
        </p>
        <p>
          {sport === "nfl"
            ? "In Gridiron All Star and Traditional, multiply each player’s base points by the card multiplier recorded when your lineup locked. Round each player’s contribution to two decimal places, then add them for your team total."
            : `The ${sportDisplayName(sport)} event rules shown here use base points at 1.0×. Each player’s contribution is rounded to two decimal places, then added to the team total. Saving a private team earns no round score.`}
        </p>
        <figure className="scoring-example">
          <figcaption>Gridiron example · Legendary card</figcaption>
          <div className="scoring-equation">
            <span>
              <b>{formatBasePoints(exampleBase)}</b> base points
            </span>
            <i>×</i>
            <span>
              <b>{(legendary.multiplierTenths / 10).toFixed(1)}</b> multiplier
            </span>
            <i>=</i>
            <span>
              <b>
                {formatBasePoints(
                  rarityPoints(exampleBase, legendary.multiplierTenths),
                )}
              </b>{" "}
              team points
            </span>
          </div>
        </figure>
      </section>
      <section className="sport-scoring-panel">
        <h2>Scoring breakdown</h2>
        {sport === "nfl" && (
          <p>
            Full PPR means a point per reception. Each reception earns 1 base
            point, in addition to any points for receiving yards or a touchdown.
          </p>
        )}
        {sport === "nrl" && (
          <p>
            Only complete distance intervals count in each match. Running 95
            metres earns 9 points (9 complete lots of 10). Kicking 299 metres
            also earns 9 points (9 complete lots of 30).
          </p>
        )}
        <table className="rules-rarity-table">
          <thead>
            <tr>
              <th scope="col">Statistic</th>
              <th scope="col">Base points</th>
            </tr>
          </thead>
          <tbody>
            {scoringRows(rules).map((row) => (
              <tr key={row.action}>
                <td>{row.action}</td>
                <td>{row.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="sport-scoring-panel">
        <h2>Card rarity multipliers</h2>
        <p>
          Both Gridiron formats use this scale. A Core card contributes its full
          base score at 1.0×.
        </p>
        <table className="rules-rarity-table">
          <thead>
            <tr>
              <th scope="col">Rarity</th>
              <th scope="col">Multiplier</th>
            </tr>
          </thead>
          <tbody>
            {rarities.map((rarity) => (
              <tr key={rarity}>
                <td>{rarityRule(rarity).label}</td>
                <td>
                  {(rarityRule(rarity).multiplierTenths / 10).toFixed(1)}×
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <details>
          <summary>Rules version</summary>
          <p>
            Past competition results use the rules that applied to that
            competition. Open Rules from its lineup to see them.
          </p>
          <p>
            Match statistics on this page use <code>{rules.version}</code>.
          </p>
        </details>
      </section>
      <section className="sport-scoring-panel" aria-busy={loading}>
        <h2>Player statistics by round</h2>
        <p className="form-help">
          You can view a player’s published match statistics even when no Docked
          competition is running.
        </p>
        <p className="form-help">
          {sport === "nfl"
            ? "Gridiron updates after games finish. The round leaderboard stays provisional until every game is final and all selected players have a score or a confirmed zero. A pending score means we’re still waiting for stats."
            : "Match results show the game’s outcome. Player fantasy scores need verified player statistics. A round stays provisional until its results are finalised under that competition’s rules."}
        </p>
        {error && (
          <p role="alert">
            {error}{" "}
            <button type="button" onClick={() => setAttempt((x) => x + 1)}>
              Retry
            </button>
          </p>
        )}
        {loading && <p role="status">Loading player statistics…</p>}
        {data?.unavailable && <p>{data.unavailable}</p>}
        {data && sport !== "nfl" && (
          <Link href={`/fantasy/history?sport=${sport}`}>
            View match results
          </Link>
        )}
        {data && data.rounds.length > 0 && (
          <>
            <div className="sport-scoring-filters">
              {[...new Set(data.rounds.map((r) => r.season))].length > 1 && (
                <label>
                  Archive season
                  <select
                    value={filters.season || data.season || ""}
                    disabled={loading}
                    onChange={(e) =>
                      reset({ season: e.target.value, round: "" })
                    }
                  >
                    {[...new Set(data.rounds.map((r) => r.season))].map(
                      (season) => (
                        <option key={season}>{season}</option>
                      ),
                    )}
                  </select>
                </label>
              )}
              <label>
                Round
                <select
                  value={filters.round || data.round || ""}
                  disabled={loading}
                  onChange={(e) => reset({ round: e.target.value })}
                >
                  {data.rounds
                    .filter((r) => r.season === (filters.season || data.season))
                    .map((r) => (
                      <option value={r.round} key={r.round}>
                        Round {r.round}
                      </option>
                    ))}
                </select>
              </label>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  reset({ search });
                }}
              >
                <label>
                  Player
                  <input
                    type="search"
                    maxLength={80}
                    placeholder="Find a player"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </label>
                <button type="submit" disabled={loading}>
                  Search
                </button>
              </form>
            </div>
            <p className="form-help">
              Round {data.round} · {data.total} player results · Base points
              only. Post-game statistics can be corrected.
            </p>
            {!loading && !error && data.rows.length === 0 && (
              <p>No matching player results.</p>
            )}
            <div className="sport-scoring-players">
              {data.rows.map((row) => (
                <article
                  key={`${row.player}:${row.game.id}`}
                  className="sport-scoring-player"
                >
                  <header>
                    <div>
                      <h3>{row.name}</h3>
                      <p>
                        {row.position}
                        {row.game.opponent
                          ? ` · ${row.game.venue === "away" ? "at" : "vs"} ${row.game.opponent}`
                          : ""}
                      </p>
                    </div>
                    <strong>
                      {formatBasePoints(row.game.base)}
                      <small>BASE PTS</small>
                    </strong>
                  </header>
                  <p className="form-help">
                    {row.game.scoringStatus}
                    {row.game.incomplete ? " · Partial game coverage" : ""}
                  </p>
                  <details>
                    <summary>Scoring details</summary>
                    {row.game.parts.some((part) => part.quantity !== 0) ? (
                      <dl>
                        {row.game.parts
                          .filter((part) => part.quantity !== 0)
                          .map((part) => (
                            <div key={part.statistic}>
                              <dt>
                                {scoringStatLabel(part.statistic)} ×{" "}
                                {part.quantity}
                              </dt>
                              <dd>{points(part.centipoints)}</dd>
                            </div>
                          ))}
                      </dl>
                    ) : (
                      <p>
                        {row.game.base === 0
                          ? "Confirmed zero contribution."
                          : "We’re still waiting for a confirmed score."}
                      </p>
                    )}
                    <small>Revision {row.game.revision}</small>
                    {row.scoringVersion !== rules.version && (
                      <details>
                        <summary>Rules version for this game</summary>
                        <code>{row.scoringVersion}</code>
                      </details>
                    )}
                    {row.game.updatedAt && (
                      <p className="form-help">
                        Updated{" "}
                        {new Date(row.game.updatedAt).toLocaleString("en-AU")}
                      </p>
                    )}
                  </details>
                </article>
              ))}
            </div>
            {(data.page > 0 || data.hasMore) && (
              <nav
                className="sport-scoring-pagination"
                aria-label="Player results pages"
              >
                <button
                  disabled={loading || data.page === 0}
                  onClick={() =>
                    setFilters((old) => ({
                      ...old,
                      page: Math.max(0, old.page - 1),
                    }))
                  }
                >
                  Previous
                </button>
                <span>Page {data.page + 1}</span>
                <button
                  disabled={loading || !data.hasMore}
                  onClick={() =>
                    setFilters((old) => ({ ...old, page: old.page + 1 }))
                  }
                >
                  Next
                </button>
              </nav>
            )}
            {data.lastSuccess && (
              <p className="form-help">
                Last published{" "}
                {new Date(data.lastSuccess).toLocaleString("en-AU")}.
              </p>
            )}
          </>
        )}
      </section>
    </>
  );
}
