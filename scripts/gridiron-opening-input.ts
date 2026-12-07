import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { rarityRule } from "../src/core/card-rarity";
import { gridironMode } from "../src/core/gridiron-rounds";
import { nflSeven } from "../src/core/nfl-seven";

const capture = z.object({
  season: z.literal(2026),
  round: z.literal(13),
  capturedAt: z
    .string()
    .regex(
      /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::?\d{2})?)$/,
    ),
  slots: z
    .array(
      z.object({
        member: z.uuid(),
        mode: gridironMode,
        slot: z.string(),
        card_id: z.uuid(),
        player_id: z.uuid(),
        player: z.string().min(1),
        position: z.string(),
        team: z.string().nullable(),
        rarity: z.string(),
        captured_at: z.string(),
      }),
    )
    .min(1),
});
/** Prepare the one approved retrospective lineup capture for review. No network or SQL execution.
 * Pipe the decrypted owner capture via stdin. Keep the resulting SQL private. */
export function openingStatements(
  input: unknown,
  schedule: { games: { week: number; kickoff: number | null }[] },
) {
  const src = capture.parse(input);
  const first = (week: number) => {
    const times = schedule.games
      .filter((g) => g.week === week)
      .map((g) => g.kickoff);
    if (!times.length || times.some((t) => t === null || !Number.isFinite(t)))
      throw Error("Incomplete kickoff schedule");
    return new Date(Math.min(...(times as number[])) * 1000).toISOString();
  };
  const w13 = first(13),
    w14 = first(14);
  const at = Date.parse(src.capturedAt);
  if (!(Date.parse(w13) <= at && at < Date.parse(w14)))
    throw Error("Capture outside Round 13");
  const seen = new Set<string>(),
    entries = new Map<
      string,
      { member: string; mode: string; slots: Record<string, unknown>[] }
    >();
  for (const s of src.slots) {
    const key = s.member + "/" + s.mode;
    const e = entries.get(key) ?? { member: s.member, mode: s.mode, slots: [] };
    if (
      s.captured_at !== src.capturedAt ||
      seen.has(s.card_id) ||
      !nflSeven.slots.some(
        (p) => p.id === s.slot && p.positions.includes(s.position),
      ) ||
      e.slots.some((p) => p.slot === s.slot || p.player === s.player_id)
    )
      throw Error("Inconsistent opening lineup");
    seen.add(s.card_id);
    e.slots.push({
      slot: s.slot,
      card: s.card_id,
      player: s.player_id,
      name: s.player,
      team: s.team,
      position: s.position,
      tier: s.rarity,
      tenths: rarityRule(s.rarity).multiplierTenths,
    });
    entries.set(key, e);
  }
  const quote = (value: string) => "'" + value.replaceAll("'", "''") + "'";
  const calendar = [
    {
      week: 13,
      locks: w13,
      opens: new Date(Date.parse(w13) - 7 * 86_400_000).toISOString(),
    },
  ];
  for (let week = 14; week <= 18; week++) {
    if (!schedule.games.some((g) => g.week === week)) break;
    const opens = calendar[calendar.length - 1].locks;
    const locks = first(week);
    if (Date.parse(locks) <= Date.parse(opens))
      throw Error("Invalid kickoff order");
    calendar.push({ week, opens, locks });
  }
  const calendarValues = calendar
    .map(
      ({ week, opens, locks }) =>
        `(2026,${week},${quote(opens)}::timestamptz,${quote(locks)}::timestamptz)`,
    )
    .join(",\n ");
  const json = quote(JSON.stringify([...entries.values()]));
  // Refuse to recapture a member from a different file. Reapplying the same capture is idempotent.
  return `begin;
set local standard_conforming_strings=on;
insert into public_gameplay.gridiron_weeks(season,week,opens_at,locks_at) values
 ${calendarValues} on conflict do nothing;
do $verify$ begin
 if exists(select from (values ${calendarValues}) s(season,week,opens_at,locks_at)
  left join public_gameplay.gridiron_weeks w using(season,week)
  where w.locks_at is distinct from s.locks_at or w.opens_at is distinct from s.opens_at)
 then raise exception 'Review kickoff difference'; end if;
end $verify$;
create temporary table gridiron_opening_input on commit drop as select * from jsonb_to_recordset(${json}::jsonb) as s(member uuid, mode text, slots jsonb);
insert into public_gameplay.gridiron_entries(season,week,member,mode,slots,saved_at)
 select 2026,13,member,mode,slots,${quote(src.capturedAt)}::timestamptz from gridiron_opening_input on conflict do nothing;
do $verify$ begin
 if exists(select 1 from public_gameplay.gridiron_entries e full join gridiron_opening_input i on (e.member,e.mode)=(i.member,i.mode)
 where (e.season=2026 and e.week=13 or e.member is null) and (e.slots is distinct from i.slots or e.saved_at is distinct from ${quote(src.capturedAt)}::timestamptz))
 then raise exception 'Existing opening snapshot differs'; end if;
end $verify$;
commit;\n`;
}
async function main() {
  const [schedulePath, outputPath] = process.argv.slice(2);
  if (!schedulePath || !outputPath)
    throw Error(
      "Pass the reviewed schedule file and a private output path; pipe the opening capture on stdin.",
    );
  let input = "";
  for await (const chunk of process.stdin) {
    input += chunk;
    if (input.length > 1_000_000) throw Error("Capture too large");
  }
  const sql = openingStatements(
    JSON.parse(input),
    JSON.parse(await readFile(schedulePath, "utf8")),
  );
  await writeFile(outputPath, sql, { flag: "wx", mode: 0o600 });
  console.log(
    "Prepared private opening input. SHA-256 " +
      createHash("sha256").update(sql).digest("hex"),
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  void main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
