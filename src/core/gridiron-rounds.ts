import { z } from "zod";

export const gridironSeason = 2026;
export const gridironFirstWeek = 13;
export const gridironMode = z.enum(["OPEN", "SALARY_CAP"]);
export const gridironWeek = z.coerce
  .number()
  .int()
  .min(gridironFirstWeek)
  .max(18);
export const gridironEnabled = () =>
  process.env.NEXT_PUBLIC_DOCKED_GRIDIRON_ROUNDS === "true";
export type BoardWeek = {
  week: number;
  opens: string;
  locks: string;
  final: boolean;
  rollingUntil?: string | null;
};
export type BoardRow = {
  key: string;
  name: string;
  mine: boolean;
  points: number | null;
  played: number;
  selected: number;
  rank: number | null;
};
export type BoardPlayer = {
  averageScore?: number | null;
  slot: string;
  name: string;
  position: string;
  team: string | null;
  tier: string;
  tenths: number;
  points: number | null;
};
export type RoundCardDetail = {
  base: number | null;
  points: number | null;
  parts: { statistic: string; quantity: number; centipoints: number }[] | null;
  serial: number | null;
  colour: string | null;
  accentColour: string | null;
  verifiedJerseyNumber: number | null;
};
export type GridironBoard = {
  weeks: BoardWeek[];
  week?: number;
  serverTime?: string;
  nextPlayerLock?: string | null;
  canEdit?: boolean;
  editsPaused?: boolean;
  roundRows?: BoardRow[];
  seasonRows?: BoardRow[];
  players?: BoardPlayer[];
  postgame?: { completed: number; total: number; checked: string } | null;
  seasonProvisional?: boolean;
};
export function displayedPoints(cents: number | null | undefined) {
  return cents == null
    ? "—"
    : (cents / 100).toLocaleString("en-AU", { maximumFractionDigits: 2 });
}
