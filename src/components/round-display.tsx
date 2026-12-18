import { displayedPoints, type BoardRow } from "@/core/gridiron-rounds";
import { AdminIcon } from "./admin-icon";
import { productName } from "@/brand/customer-brand";

function place(rank?: number | null) {
  if (rank == null) return "—";
  const suffix =
    rank % 100 >= 11 && rank % 100 <= 13
      ? "th"
      : ({ 1: "st", 2: "nd", 3: "rd" }[rank % 10] ?? "th");
  return rank + suffix;
}
export function RoundTable({
  rows,
  season,
}: {
  rows: BoardRow[];
  season: boolean;
}) {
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
          <th scope="col" aria-label="Rank">
            #
          </th>
          <th scope="col">Username</th>
          <th
            scope="col"
            aria-label={season ? "Rounds scored" : "Players scored"}
          >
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
                  {row.name.replace(/^@/, "").slice(0, 1).toUpperCase()}
                </span>
                <span>
                  {row.name === "Docked member"
                    ? productName + " member"
                    : row.name}
                  {row.mine && <small>Your team</small>}
                </span>
              </span>
            </th>
            <td>
              {season && !row.selected ? (
                "—"
              ) : (
                <>
                  {row.played} / {row.selected}
                </>
              )}
            </td>
            <td>{displayedPoints(row.points)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function RoundPicker({
  weeks,
  week,
  selectWeek,
  stateLabel,
  season = false,
  compact = false,
}: {
  weeks: readonly number[];
  week: number;
  selectWeek: (week: number) => void;
  stateLabel: string;
  season?: boolean;
  compact?: boolean;
}) {
  const index = weeks.indexOf(week);
  return (
    <div className="gr-round">
      <div className="gr-picker">
        <button
          aria-label="Previous round"
          disabled={index <= 0}
          onClick={() => selectWeek(weeks[index - 1])}
        >
          ‹
        </button>
        <select
          aria-label={season ? "Season through round" : "Select round"}
          value={week}
          onChange={(e) => selectWeek(Number(e.target.value))}
        >
          {weeks.map((w) => (
            <option key={w} value={w}>
              {season
                ? (compact ? "Through R" : "Through round ") + w
                : "Round " + w}
            </option>
          ))}
        </select>
        <button
          aria-label="Next round"
          disabled={index >= weeks.length - 1}
          onClick={() => selectWeek(weeks[index + 1])}
        >
          ›
        </button>
      </div>
      <span className="gr-status" data-state={stateLabel}>
        {stateLabel}
      </span>
    </div>
  );
}

export function RoundSummary({
  mine,
  mineSeason,
  filled,
  capacity,
}: {
  mine?: BoardRow;
  mineSeason?: BoardRow;
  filled?: number;
  capacity: number;
}) {
  return (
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
      {filled !== undefined && (
        <p className="gr-progress">
          <span>
            <AdminIcon name="users" />
            <b>
              {mine?.played ?? 0} / {filled}
            </b>{" "}
            players scored
          </span>
          <span>
            <AdminIcon name="cards" />
            <b>
              {filled} / {capacity}
            </b>{" "}
            filled
          </span>
        </p>
      )}
    </div>
  );
}

export function LeaderboardPeriod({
  season,
  setSeason,
}: {
  season: boolean;
  setSeason: (season: boolean) => void;
}) {
  return (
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
  );
}
