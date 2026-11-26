export const cardStatisticsSeason = 2026;
export const nflStatisticsThroughWeek = 11;

export const seasonStatistics = {
  nfl: {
    passing_attempts: "Pass attempts",
    passing_completions: "Completions",
    rushing_attempts: "Carries",
    passing_yards: "Passing yards",
    passing_touchdowns: "Passing TDs",
    interceptions_thrown: "Interceptions",
    rushing_yards: "Rushing yards",
    rushing_touchdowns: "Rushing TDs",
    receptions: "Receptions",
    receiving_targets: "Targets",
    receiving_yards: "Receiving yards",
    receiving_touchdowns: "Receiving TDs",
  },
  afl: {
    kicks: "Kicks",
    handballs: "Handballs",
    disposals: "Disposals",
    marks: "Marks",
    tackles: "Tackles",
    goals: "Goals",
    behinds: "Behinds",
    hitouts: "Hitouts",
    freesFor: "Frees for",
    freesAgainst: "Frees against",
  },
  nrl: {
    runMetres: "Run metres",
    tackles: "Tackles",
    tries: "Tries",
    lineBreaks: "Line breaks",
    tryAssists: "Try assists",
    tackleBreaks: "Tackle breaks",
    offloads: "Offloads",
    goals: "Goals",
  },
} as const;
export type SummarySport = keyof typeof seasonStatistics;
export type SeasonCardSummary = {
  season: number;
  averageScore: number;
  games: number | null;
  stats: Record<string, number>;
};
export function cardStatRows(
  sport: SummarySport,
  position: string,
  stats: Record<string, number>,
) {
  const labels: Record<string, string> = seasonStatistics[sport];
  const order =
    sport === "nfl"
      ? position === "QB"
        ? [
            "passing_yards",
            "passing_touchdowns",
            "passing_attempts",
            "passing_completions",
            "interceptions_thrown",
            "rushing_yards",
          ]
        : position === "RB"
          ? [
              "rushing_yards",
              "rushing_touchdowns",
              "rushing_attempts",
              "receiving_touchdowns",
              "receptions",
              "receiving_yards",
            ]
          : [
              "receptions",
              "receiving_targets",
              "rushing_yards",
              "rushing_touchdowns",
              "receiving_yards",
              "receiving_touchdowns",
            ]
      : Object.keys(labels);
  return [...new Set([...order, ...Object.keys(labels)])]
    .filter((key) => Object.hasOwn(stats, key))
    .slice(0, 6)
    .map((key) => ({ label: labels[key], value: stats[key] }));
}
