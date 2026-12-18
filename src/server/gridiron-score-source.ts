import { createHash } from "node:crypto";
import { parseStatisticsCsv } from "../core/postgame-nflverse";
import { fetchNflDataset } from "./nflverse-bundle";
import { gridironUpdates } from "./gridiron-postgame";
import { gridironSeason } from "../core/gridiron-rounds";

const scheduleURL =
  "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv";
export type ScoreTarget = {
  wk: number;
  player: string;
  pos: string;
  provider: string;
};
export type ScoreCache = {
  total?: number;
  scheduleTag?: string;
  awaitingStats?: number;
  scope?: string;
  etag?: string;
  scored?: number;
  sourceHash?: string;
  finals?: string[];
  scoredPlayers?: string[];
};
export function roundGames(csv: string, week: number) {
  const games = parseStatisticsCsv(csv, {
    columns: [
      "season",
      "week",
      "game_type",
      "game_id",
      "home_team",
      "away_team",
      "home_score",
      "away_score",
      "result",
    ],
    maxChars: 8_000_000,
    maxRows: 30000,
    maxColumns: 180,
  }).filter(
    (r) =>
      r.season === String(gridironSeason) &&
      r.week === String(week) &&
      r.game_type === "REG",
  );
  if (
    !games.length ||
    games.length > 16 ||
    new Set(games.map((g) => g.game_id)).size !== games.length
  )
    throw Error("Invalid round schedule");
  const finals = new Set<string>();
  for (const g of games) {
    if (
      !/^[A-Z]{2,3}$/.test(g.home_team) ||
      !/^[A-Z]{2,3}$/.test(g.away_team) ||
      g.home_team === g.away_team ||
      g.game_id !==
        [
          gridironSeason,
          String(week).padStart(2, "0"),
          g.away_team,
          g.home_team,
        ].join("_")
    )
      throw Error("Game identity mismatch");
    if (
      [g.home_score, g.away_score, g.result].some(
        (value) => value === "" || value === "NA",
      )
    )
      continue;
    if (
      !/^\d+$/.test(g.home_score) ||
      !/^\d+$/.test(g.away_score) ||
      !/^-?\d+$/.test(g.result) ||
      Number(g.home_score) - Number(g.away_score) !== Number(g.result)
    )
      throw Error("Invalid published game result");
    finals.add(g.game_id);
  }
  return { total: games.length, finals };
}
async function readSchedule(week: number, previous: ScoreCache, fetcher: typeof fetch) {
  const cached = previous.scheduleTag && previous.total && previous.finals
    ? { tag: previous.scheduleTag, total: previous.total, finals: previous.finals }
    : null;
  const res = await fetcher(scheduleURL, {
    headers: cached ? { "If-None-Match": cached.tag } : undefined,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  // Game results and player lines are released independently. Even a 304
  // here must still allow the player file to advance.
  if (res.status === 304 && cached)
    return { total: cached.total, finals: new Set(cached.finals), scheduleTag: cached.tag };
  const reader = res.body?.getReader();
  if (!res.ok || !reader) throw Error("Schedule unavailable");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    bytes += part.value.length;
    if (bytes > 8_000_000) {
      await reader.cancel();
      throw Error("Schedule too large");
    }
    chunks.push(part.value);
  }
  return {
    ...roundGames(Buffer.concat(chunks).toString("utf8"), week),
    scheduleTag: res.headers.get("etag") ?? undefined,
  };
}
// Retain only the scoring inputs that contributed to a verified postgame score.
export async function readRoundScores(
  week: number,
  targets: ScoreTarget[],
  previous: ScoreCache = {},
  fetcher = fetch,
) {
  const { total, finals, scheduleTag } = await readSchedule(week, previous, fetcher);
  if (previous.finals?.some((game) => !finals.has(game)))
    throw Error("Previously completed game missing in schedule");
  const scope = createHash("sha256")
    .update(
      JSON.stringify([
        "round-card-breakdown-v2", week,
        [...finals].sort(),
        targets.map((t) => [t.player, t.provider, t.pos].join("/")).sort(),
      ]),
    )
    .digest("hex");
  const receipt = {
    total,
    scheduleTag,
    awaitingStats: 0,
    finals: [...finals].sort(),
    scope,
    scored: 0,
    etag: null as string | null,
    sourceHash: null as string | null,
  };
  type Point = { player: string; base: number; game: string; parts: NonNullable<ReturnType<typeof gridironUpdates>[number]["parts"]> };
  if (!finals.size || !targets.length)
    return { receipt, points: [] as Point[] };
  const csv = await fetchNflDataset(
    "weekly",
    gridironSeason,
    { etag: scope === previous.scope ? previous.etag : null },
    fetcher,
  );
  if (csv.notModified) {
    if (scope !== previous.scope || !previous.etag)
      throw Error("Invalid source cache response");
    return {
      receipt: {
        ...receipt,
        etag: previous.etag,
        sourceHash: previous.sourceHash ?? null,
        scored: previous.scored ?? 0,
        awaitingStats: previous.awaitingStats ?? 0,
      },
      points: [] as Point[],
    };
  }
  // A completed fixture with no rows yet is distinct from a game in which
  // no selected player recorded a stat. Neither is evidence for a zero.
  const waiting = new Set(finals);
  for (const row of csv.body.rows) {
    if (row.season === String(gridironSeason) && row.season_type === "REG" && row.week === String(week))
      waiting.delete(row.game_id);
  }
  const updates = gridironUpdates(
    targets,
    csv.body.rows,
    finals,
    gridironSeason,
  );
  const points = updates.flatMap((row) =>
    row.base !== null && row.game && row.parts
      ? [{ player: row.player, base: row.base, game: row.game, parts: row.parts }]
      : [],
  );
  const scoredNow = new Set(points.map((p) => p.player));
  if (previous.scoredPlayers?.some((player) => !scoredNow.has(player)))
    throw Error("Previously verified score missing in file");
  return {
    receipt: {
      ...receipt,
      etag: csv.etag,
      awaitingStats: waiting.size,
      sourceHash: csv.body.sourceSha256,
      scored: points.length,
    },
    points,
  };
}
