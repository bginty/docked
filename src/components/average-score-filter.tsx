import { averageFilters, type AverageFilter } from "@/core/average-score";
import { cardStatisticsSeason } from "@/core/season-card-summary";
export function AverageScoreFilter({
  value,
  onChange,
}: {
  value: AverageFilter;
  onChange: (next: AverageFilter) => void;
}) {
  return (
    <>
      <label>
        Average score
        <select
          value={value}
          onChange={(event) => onChange(event.target.value as AverageFilter)}
        >
          {averageFilters.map((v) => (
            <option key={v} value={v}>
              {v === "any"
                ? "Any average"
                : v === "known"
                  ? "Has a published average"
                  : v + "+ points"}
            </option>
          ))}
        </select>
      </label>
      <a className="small-note" href="/roster-sources#season-averages">
        {cardStatisticsSeason} average sources
      </a>
    </>
  );
}
