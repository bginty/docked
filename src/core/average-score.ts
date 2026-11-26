import { cardStatisticsSeason } from "./season-card-summary";

export const averageFilters = [
  "any",
  "known",
  "25",
  "50",
  "75",
  "100",
] as const;
export type AverageFilter = (typeof averageFilters)[number];
export function matchesAverage(
  value: number | null | undefined,
  filter: AverageFilter,
) {
  return (
    filter === "any" ||
    (value != null && (filter === "known" || value >= Number(filter)))
  );
}
export function averageLabel(value: number | null | undefined) {
  return value == null
    ? `${cardStatisticsSeason} avg unavailable`
    : `${cardStatisticsSeason} Avg ` +
        value.toLocaleString("en-AU", { maximumFractionDigits: 2 });
}

export function compareHighestAverage(
  a: number | null | undefined,
  b: number | null | undefined,
) {
  if (a == null) return b == null ? 0 : 1;
  if (b == null) return -1;
  return b - a;
}
