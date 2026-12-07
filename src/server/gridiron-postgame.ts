import type { Sql } from "postgres";
import { nflversePlayerStatistics } from "../core/postgame-nflverse";
import { officialPositionMatches } from "../core/nfl-card-eligibility";
import { nflFutureVersions } from "../core/nfl-postgame-policy";
import { gridironPlayerScore } from "../core/gridiron-round-scoring";
import { nflResource, retainedNflSource } from "./nflverse-bundle";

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
    let base: number | null = null;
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
      if (stats) base = gridironPlayerScore(target.pos, stats, "CORE").base;
    }
    return {
      wk: target.wk,
      player: target.player,
      base,
      game: row?.game_id ?? null,
    };
  });
}
export async function refreshGridironScores(sql: Sql, year: number) {
  const targets = await sql<
    Target[]
  >`select * from public_gameplay.gridiron_scoring_targets(${year})`;
  if (!targets.length) return { changed: 0 };
  const [cache] =
    await sql`select raw_id from sports_feed.postgame_cache where resource=${nflResource("weekly", year)}`;
  if (!cache?.raw_id) throw Error("Gridiron weekly statistics unavailable");
  const raw = await retainedNflSource(
    sql,
    Number(cache.raw_id),
    "weekly",
    year,
  );
  const rows: Record<string, string>[] = raw.body.rows;
  const games = [
    ...new Set(
      rows
        .filter((r) => r.season === String(year) && r.season_type === "REG")
        .map((r) => r.game_id),
    ),
  ];
  const complete =
    await sql`select game_id from sports_feed.completions where game_id=any(${games}::text[])`;
  const updates = gridironUpdates(
    targets,
    rows,
    new Set(complete.map((r) => r.game_id)),
    year,
  );
  const [result] =
    await sql`select public_gameplay.gridiron_apply_stats(${year},${raw.id},${sql.json(updates)}) changed`;
  return { changed: Number(result.changed) };
}
