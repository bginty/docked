import { createHash } from "node:crypto";
import { z } from "zod";
import { parseStatisticsCsv } from "../core/postgame-nflverse";
import { officialPositionMatches } from "../core/nfl-card-eligibility";
import { gridironPlayerScore } from "../core/gridiron-round-scoring";
import { gridironSeason } from "../core/gridiron-rounds";
import {
  readRoundScores,
  type ScoreCache,
  type ScoreTarget,
} from "./gridiron-score-source";

const site = "https://site.api.espn.com/apis/site/v2/sports/football/nfl";
const core = "https://sports.core.api.espn.com/v2/sports/football/leagues/nfl";
const playerURL =
  "https://github.com/nflverse/nflverse-data/releases/download/players/players.csv";
const id = z.string().regex(/^\d+$/);
const status = z.object({
  type: z.object({
    state: z.enum(["pre", "in", "post"]),
    completed: z.boolean(),
  }),
});
const competitor = z.object({
  id,
  homeAway: z.enum(["home", "away"]),
  team: z.object({ abbreviation: z.string() }),
});
const competition = z.object({
  id,
  competitors: z.array(competitor).length(2),
  status,
});
const eventSchema = z.object({
  id,
  season: z.object({ year: z.number(), type: z.number() }),
  week: z.object({ number: z.number() }),
  competitions: z.array(competition).length(1),
});
const clubs = new Set(
  "ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LA LAC LV MIA MIN NE NO NYG NYJ PHI PIT SEA SF TB TEN WAS".split(
    " ",
  ),
);
const club = (s: string) => (s === "WSH" ? "WAS" : s === "LAR" ? "LA" : s);
type Game = {
  event: string;
  game: string;
  teams: z.infer<typeof competitor>[];
  final: boolean;
  live: boolean;
};
type Point = Awaited<ReturnType<typeof readRoundScores>>["points"][number];
type LiveCache = ScoreCache & { verifiedPlayers?: string[] };

export function espnGames(raw: unknown, week: number): Game[] {
  const events = z
    .object({ events: z.array(eventSchema).min(1).max(16) })
    .parse(raw).events;
  const seen = new Set<string>();
  return events.map((e) => {
    const c = e.competitions[0];
    const away = c.competitors.find((t) => t.homeAway === "away");
    const home = c.competitors.find((t) => t.homeAway === "home");
    if (
      e.season.year !== gridironSeason ||
      e.season.type !== 2 ||
      e.week.number !== week ||
      c.id !== e.id ||
      !away ||
      !home
    )
      throw Error("Live game identity mismatch");
    for (const t of c.competitors) {
      const name = club(t.team.abbreviation);
      if (!clubs.has(name) || seen.has(name))
        throw Error("Duplicate or unknown club");
      seen.add(name);
    }
    if (c.status.type.completed !== (c.status.type.state === "post"))
      throw Error("Inconsistent game status");
    return {
      event: e.id,
      game: `${gridironSeason}_${String(week).padStart(2, "0")}_${club(away.team.abbreviation)}_${club(home.team.abbreviation)}`,
      teams: c.competitors,
      final: c.status.type.completed,
      live: c.status.type.state === "in",
    };
  });
}

// All fields are explicit. Missing values never become a zero, and passing INT
// is deliberately scoped to passing rather than the defensive category.
export const espnFields = {
  passing_yards: ["passing", "passingYards"],
  passing_touchdowns: ["passing", "passingTouchdowns"],
  interceptions_thrown: ["passing", "interceptions"],
  passing_two_point_conversions: ["passing", "twoPtPass"],
  rushing_yards: ["rushing", "rushingYards"],
  rushing_touchdowns: ["rushing", "rushingTouchdowns"],
  rushing_two_point_conversions: ["rushing", "twoPtRush"],
  receiving_yards: ["receiving", "receivingYards"],
  receptions: ["receiving", "receptions"],
  receiving_touchdowns: ["receiving", "receivingTouchdowns"],
  receiving_two_point_conversions: ["receiving", "twoPtReception"],
  fumbles_lost: ["general", "fumblesLost"],
} as const;
export function espnStatistics(
  raw: unknown,
  identity?: { event: string; team: string; athlete: string },
) {
  if (identity) {
    const refs = z
      .object({
        $ref: z.string(),
        athlete: z.object({ $ref: z.string() }),
        competition: z.object({ $ref: z.string() }),
      })
      .parse(raw);
    const base = `/v2/sports/football/leagues/nfl`;
    for (const [ref, path] of [
      [
        refs.$ref,
        `${base}/events/${identity.event}/competitions/${identity.event}/competitors/${identity.team}/roster/${identity.athlete}/statistics/0`,
      ],
      [
        refs.athlete.$ref,
        `${base}/seasons/${gridironSeason}/athletes/${identity.athlete}`,
      ],
      [
        refs.competition.$ref,
        `${base}/events/${identity.event}/competitions/${identity.event}`,
      ],
    ]) {
      const url = new URL(ref);
      if (url.hostname !== "sports.core.api.espn.com" || url.pathname !== path)
        throw Error("Stat response identity mismatch");
    }
  }
  const data = z
    .object({
      splits: z.object({
        name: z.literal("game"),
        categories: z.array(
          z.object({
            name: z.string(),
            stats: z.array(
              z.object({ name: z.string(), value: z.number().finite() }),
            ),
          }),
        ),
      }),
    })
    .parse(raw);
  return Object.fromEntries(
    Object.entries(espnFields).map(([key, [category, name]]) => {
      const groups = data.splits.categories.filter((c) => c.name === category);
      const values = groups.flatMap((c) =>
        c.stats.filter((s) => s.name === name),
      );
      if (
        groups.length !== 1 ||
        values.length !== 1 ||
        !Number.isSafeInteger(values[0].value) ||
        Math.abs(values[0].value) > 2000 ||
        (!key.endsWith("yards") && values[0].value < 0)
      )
        throw Error("Incomplete live scoring fields");
      return [key, values[0].value];
    }),
  );
}

async function boundedText(
  url: string,
  fetcher: typeof fetch,
  signal: AbortSignal,
  limit = 8_000_000,
) {
  const res = await fetcher(url, {
    cache: "no-store",
    redirect: url === playerURL ? "follow" : "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
  });
  const reader = res.body?.getReader();
  if (!res.ok || !reader) throw Error("Live source unavailable");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw Error("Live source too large");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
async function pool<T, R>(
  items: T[],
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(6, items.length) }, async () => {
      while (cursor < items.length) {
        const at = cursor++;
        out[at] = await worker(items[at]);
      }
    }),
  );
  return out;
}

export async function readLiveRoundScores(
  week: number,
  targets: ScoreTarget[],
  previous: LiveCache = {},
  fetcher = fetch,
) {
  if (
    !Number.isInteger(week) ||
    week < 15 ||
    week > 18 ||
    targets.length > 2000 ||
    targets.some((t) => t.wk !== week)
  )
    throw Error("Invalid live round");
  const deadline = AbortSignal.timeout(85000);
  const json = async (url: string) =>
    JSON.parse(await boundedText(url, fetcher, deadline));
  // A complete fresh canonical snapshot prevents a 304 from hiding which players
  // have reconciled. Its absence must not disable the independent live feed.
  const canonicalPromise = readRoundScores(
    week,
    targets,
    { scoredPlayers: previous.verifiedPlayers },
    fetcher,
  ).catch(() => null);
  const [canonical, schedule] = await Promise.all([
    canonicalPromise,
    json(
      `${site}/scoreboard?dates=${gridironSeason}&seasontype=2&week=${week}&limit=100`,
    ).catch(() => null),
  ]);
  if (!schedule) {
    if (
      !canonical ||
      previous.finals?.some((g) => !canonical.receipt.finals.includes(g))
    )
      throw Error("Live schedule unavailable");
    return {
      points: canonical.points,
      receipt: {
        ...canonical.receipt,
        liveGames: [],
        awaitingReconciliation: canonical.receipt.awaitingStats,
        verifiedPlayers: [
          ...new Set([
            ...(previous.verifiedPlayers ?? []),
            ...canonical.points.map((p) => p.player),
          ]),
        ],
        source: "nflverse-fallback",
        failedGames: [] as string[],
      },
    };
  }
  const games = espnGames(schedule, week);
  if (canonical && canonical.receipt.total !== games.length)
    throw Error("Schedules disagree");
  const finals = games.filter((g) => g.final).map((g) => g.game);
  if (
    [...(previous.finals ?? []), ...(canonical?.receipt.finals ?? [])].some(
      (g) => !finals.includes(g),
    )
  )
    throw Error("Completed game regressed");
  const verified = new Set([
    ...(previous.verifiedPlayers ?? []),
    ...(canonical?.points.map((p) => p.player) ?? []),
  ]);
  const mapping = parseStatisticsCsv(
    await boundedText(playerURL, fetcher, deadline),
    {
      columns: ["gsis_id", "espn_id", "position"],
      maxChars: 8_000_000,
      maxRows: 40000,
      maxColumns: 100,
    },
  );
  const byProvider = new Map<string, typeof mapping>();
  for (const row of mapping) {
    const rows = byProvider.get(row.gsis_id) ?? [];
    rows.push(row);
    byProvider.set(row.gsis_id, rows);
  }
  const espnProviders = new Map<string, Set<string>>();
  for (const row of mapping) {
    const providers = espnProviders.get(row.espn_id) ?? new Set<string>();
    providers.add(row.gsis_id);
    espnProviders.set(row.espn_id, providers);
  }
  const candidates = targets.flatMap((t) => {
    if (verified.has(t.player)) return [];
    const rows = byProvider.get(t.provider) ?? [];
    const row = rows.length === 1 ? rows[0] : null;
    return row &&
      /^\d+$/.test(row.espn_id) &&
      espnProviders.get(row.espn_id)?.size === 1 && officialPositionMatches(row.position, t.pos)
      ? [{ ...t, espn: row.espn_id }]
      : [];
  });
  const active = games.filter((g) => g.live || g.final);
  const failures: string[] = [];
  const summaries = await pool(active, async (g) => {
    try {
      const summary = z
        .object({
          header: z.object({
            id,
            season: z.object({ year: z.number(), type: z.number() }),
            week: z.number(),
            competitions: z.array(competition).length(1),
          }),
          boxscore: z.object({
            players: z
              .array(
                z.object({
                  team: z.object({ id, abbreviation: z.string() }),
                  statistics: z.array(
                    z.object({
                      name: z.string(),
                      keys: z.array(z.string()),
                      athletes: z.array(
                        z.object({
                          athlete: z.object({ id }),
                          stats: z.array(z.string()),
                        }),
                      ),
                    }),
                  ),
                }),
              )
              .length(2),
          }),
        })
        .parse(await json(`${site}/summary?event=${g.event}`));
      if (
        summary.header.id !== g.event ||
        summary.header.season.year !== gridironSeason ||
        summary.header.season.type !== 2 ||
        summary.header.week !== week ||
        summary.header.competitions[0].status.type.completed !== g.final
      )
        throw Error("Summary mismatch");
      const seen = new Set<string>();
      return summary.boxscore.players.flatMap((team) => {
        if (
          !g.teams.some(
            (t) =>
              t.id === team.team.id &&
              club(t.team.abbreviation) === club(team.team.abbreviation),
          )
        )
          throw Error("Summary team mismatch");
        if (seen.has(team.team.id)) throw Error("Repeated team");
        seen.add(team.team.id);
        const participants = new Set(
          team.statistics.flatMap((s) => s.athletes.map((a) => a.athlete.id)),
        );
        return candidates
          .filter((t) => participants.has(t.espn))
          .map((t) => {
            const expected: Record<string, number> = {};
            for (const [key, [category, field]] of Object.entries(espnFields)) {
              if (key.includes("two_point")) continue;
              const group = team.statistics.filter(
                (s) =>
                  s.name === (category === "general" ? "fumbles" : category),
              );
              if (group.length !== 1) throw Error("Missing box score category");
              const at = group[0].keys.indexOf(field);
              if (at < 0) throw Error("Missing box score field");
              const rows = group[0].athletes.filter(
                (a) => a.athlete.id === t.espn,
              );
              if (rows.length > 1) throw Error("Duplicate box score athlete");
              const value = rows.length ? rows[0].stats[at] : "0";
              if (!/^-?\d+$/.test(value ?? ""))
                throw Error("Invalid box score number");
              expected[key] = Number(value);
            }
            return { t, g, team: team.team.id, expected };
          });
      });
    } catch {
      failures.push(g.game);
      return [];
    }
  });
  const requests = summaries.flat();
  if (new Set(requests.map((r) => r.t.player)).size !== requests.length)
    throw Error("Ambiguous live player identity");
  const live = await pool(
    requests,
    async ({ t, g, team, expected }): Promise<Point | null> => {
      try {
        const stats = espnStatistics(
          await json(
            `${core}/events/${g.event}/competitions/${g.event}/competitors/${team}/roster/${t.espn}/statistics/0`,
          ),
          { event: g.event, team, athlete: t.espn },
        );
        if (
          Object.entries(expected).some(([key, value]) => stats[key] !== value)
        )
          throw Error("Box score and detailed stats disagree");
        const score = gridironPlayerScore(t.pos, stats, "CORE");
        return {
          player: t.player,
          game: g.game,
          base: score.base,
          parts: score.parts,
        };
      } catch {
        failures.push(g.game);
        return null;
      }
    },
  );
  const points = [
    ...(canonical?.points ?? []),
    ...live.filter((p): p is Point => p !== null),
  ].sort((a, b) => a.player.localeCompare(b.player));
  const reconciliation = canonical
    ? canonical.receipt.awaitingStats +
      finals.filter((g) => !canonical.receipt.finals.includes(g)).length
    : finals.length;
  return {
    points,
    receipt: {
      total: games.length,
      finals,
      liveGames: games.filter((g) => g.live).map((g) => g.game),
      awaitingStats: new Set(failures.filter((g) => finals.includes(g))).size,
      awaitingReconciliation: reconciliation,
      verifiedPlayers: [...verified].sort(),
      source: "espn-live+nflverse-reconciliation",
      sourceHash: createHash("sha256")
        .update(JSON.stringify(points))
        .digest("hex"),
      scored: new Set([
        ...(previous.scoredPlayers ?? []),
        ...points.map((p) => p.player),
      ]).size,
      failedGames: [...new Set(failures)],
    },
  };
}

export function readConfiguredRoundScores(
  week: number,
  targets: ScoreTarget[],
  previous: ScoreCache = {},
  fetcher = fetch,
) {
  return process.env.DOCKED_GRIDIRON_LIVE_SOURCE === "espn" &&
    week >= 15 &&
    week <= 18
    ? readLiveRoundScores(week, targets, previous, fetcher)
    : readRoundScores(week, targets, previous, fetcher);
}
