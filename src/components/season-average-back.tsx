"use client";
import { productName } from "../brand/customer-brand";
import { useEffect, useState } from "react";
import { boundedFetch } from "@/core/bounded-request";
import {
  cardStatRows,
  nflStatisticsThroughWeek,
  type SummarySport,
  type SeasonCardSummary,
} from "@/core/season-card-summary";

const format = new Intl.NumberFormat("en-AU", { maximumFractionDigits: 2 });
const scoreLabels: Record<SummarySport, string> = {
  afl: "Classic fantasy points per game",
  nfl: `${productName} base points per game`,
  nrl: "Fantasy points per game",
};
export function SeasonAverageBack({
  sport,
  player,
  position,
  active,
}: {
  sport: SummarySport;
  player: string;
  position: string;
  active: boolean;
}) {
  const [result, setResult] = useState<{
    season: number;
    summary: SeasonCardSummary | null;
  } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!active || result || failed) return;
    const abort = new AbortController();
    async function load() {
      try {
        const res = await boundedFetch(
          "/api/fantasy/season-summary?" +
            new URLSearchParams({ sport, player }),
          { signal: abort.signal, cache: "no-store" },
        );
        if (!res.ok) throw Error("Unavailable");
        const value = await res.json();
        if (!abort.signal.aborted) setResult(value);
      } catch {
        if (!abort.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => abort.abort();
  }, [active, sport, player, result, failed]);
  if (failed)
    return (
      <div role="alert">
        Season averages couldn’t load.{" "}
        <button type="button" onClick={() => setFailed(false)}>
          Retry
        </button>
      </div>
    );
  if (!result) return <p role="status">Loading season averages…</p>;
  const { summary } = result;
  const season = summary?.season ?? result.season;
  return (
    <section
      className="season-card-summary"
      aria-label={season + " season averages"}
    >
      <h3>
        {season}{" "}
        {sport === "nfl"
          ? `through Week ${nflStatisticsThroughWeek}`
          : "regular season"}
      </h3>
      {summary ? (
        <>
          <div className="season-card-score">
            <span>Average score</span>
            <strong>{format.format(summary.averageScore)}</strong>
            <small>
              {summary.games !== null
                ? summary.games +
                  " " +
                  (summary.games === 1 ? "appearance" : "appearances") +
                  " · "
                : ""}
              {scoreLabels[sport]}
            </small>
          </div>
          {Object.keys(summary.stats).length > 0 && (
            <>
              <h4>Per-game averages</h4>
              <dl>
                {cardStatRows(sport, position, summary.stats).map((row) => (
                  <div key={row.label}>
                    <dt>{row.label}</dt>
                    <dd>{format.format(row.value)}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </>
      ) : (
        <p>Season averages unavailable for this player.</p>
      )}
    </section>
  );
}
