import { nflversePlayerStatistics } from "../core/postgame-nflverse";
import { officialPositionMatches } from "../core/nfl-card-eligibility";
import { nflFutureVersions } from "../core/nfl-postgame-policy";
import { gridironPlayerScore } from "../core/gridiron-round-scoring";

type Target = { wk: number; player: string; provider: string; pos: string };
export function gridironUpdates(
  targets: Target[],
  rows: Record<string, string>[],
  completed: Set<string>,
  year: number,
) {
  const byProvider = new Map<string, Record<string, string>[]>();
  for (const row of rows) {
    if (row.season !== String(year) || row.season_type !== "REG") continue;
    const key = row.week + ":" + row.player_id;
    const group = byProvider.get(key);
    if (group) group.push(row);
    else byProvider.set(key, [row]);
  }
  return targets.map((target) => {
    const matches = byProvider.get(target.wk + ":" + target.provider) ?? [];
    const row = matches.length === 1 ? matches[0] : null;
    let score: ReturnType<typeof gridironPlayerScore> | null = null;
    if (
      row &&
      completed.has(row.game_id) &&
      officialPositionMatches(row.position, target.pos)
    ) {
      const { stats } = nflversePlayerStatistics(
        row,
        undefined,
        nflFutureVersions.sevenRoundWide,
      );
      if (stats) score = gridironPlayerScore(target.pos, stats, "CORE");
    }
    return {
      wk: target.wk,
      player: target.player,
      base: score?.base ?? null,
      parts: score?.parts ?? null,
      game: row?.game_id ?? null,
    };
  });
}
