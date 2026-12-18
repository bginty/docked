import { productName } from "../brand/customer-brand";
import type { CompetitionMode } from "./competition-display";
import type { BoardRow } from "./gridiron-rounds";
import {
  seasonStandings,
  type StandingRound,
  type StandingRow,
} from "./standings";

export type AustralianSport = "afl" | "nrl";
export const australianSeason = "2027";
const rounds = (n: number) =>
  Array.from({ length: n }, (_, index) => index + 1);
export const australianWeeks = { afl: rounds(24), nrl: rounds(27) };

export type Participant = {
  mode: CompetitionMode;
  entryKey?: string | null;
  handle: string | null;
  mine: boolean;
  filled: number;
};

function rankedRow(row: StandingRow): BoardRow {
  return {
    key: row.key,
    name: row.name,
    mine: row.isMe,
    points: row.centipoints,
    rank: row.rank,
    played: row.completedPlayers ?? 0,
    selected: row.lineup?.length ?? row.totalPlayers ?? 0,
  };
}

// The saved team is a preview for upcoming rounds. Never project it backwards
// into locked results, count it as a scored entry, or sum it once per round.
export function australianBoard(
  sport: AustralianSport,
  mode: CompetitionMode,
  week: number,
  published: StandingRound[],
  participants: Participant[] = [],
) {
  const eligible = published.filter(
    (r) =>
      r.sport === sport &&
      r.mode === mode &&
      r.season === australianSeason &&
      r.visible &&
      australianWeeks[sport].includes(r.week) &&
      r.week <= week,
  );
  const current = eligible.find((r) => r.week === week);
  const latest =
    current ??
    eligible.reduce<StandingRound | undefined>(
      (last, r) => (!last || last.week < r.week ? r : last),
      undefined,
    );
  const locked =
    !!current &&
    (current.finalised ||
      (!!current.closesAt &&
        Date.parse(current.closesAt) <= (current.serverTime ?? 0)) ||
      current.rows.some(
        (r) => r.status === "provisional" || r.status === "final",
      ));
  const status = current?.finalised
    ? "Final"
    : locked
      ? "Provisional"
      : "Upcoming";
  const roundRows = current?.rows.map(rankedRow) ?? [];
  const season =
    latest && seasonStandings(eligible, mode, australianSeason, latest.series);
  const seasonRows: BoardRow[] = (season?.rows ?? []).map((row) => ({
    ...rankedRow(row),
    played: row.weeksIncluded,
    selected: row.weeksEntered,
  }));
  if (!locked) {
    const incoming = participants.filter(
      (p) => p.mode === mode && p.filled > 0,
    );
    for (const [rows, isSeason] of [
      [roundRows, false],
      [seasonRows, true],
    ] as const) {
      const entries = new Set(rows.map((r) => r.key));
      const hasMine = rows.some((r) => r.mine);
      incoming.forEach((p, index) => {
        const name = p.handle ? "@" + p.handle : productName + " member";
        if ((p.mine && hasMine) || (p.entryKey && entries.has(p.entryKey)))
          return;
        rows.push({
          key: p.entryKey ?? "planned-" + index,
          name,
          mine: p.mine,
          rank: null,
          points: null,
          played: 0,
          selected: isSeason ? 0 : p.filled,
        });
      });
    }
  }
  const byRank = (a: BoardRow, b: BoardRow) =>
    (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.name.localeCompare(b.name);
  return {
    status,
    locked,
    roundRows: roundRows.sort(byRank),
    seasonRows: seasonRows.sort(byRank),
    included: season?.included ?? 0,
    current,
  };
}
