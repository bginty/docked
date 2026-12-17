import { readFileSync } from "node:fs";
import { z } from "zod";
import { teamColours } from "../../src/core/sport-team-colours";
import { officialRosterSource } from "../../src/core/commercial-player-roster";
import manifest from "./pool.json";
import review from "./review-20261218.json";

// Keep the original workbook and earlier batches reproducible. A review can
// refine positions on a pending row, never supply a missing identity.
const followUp = new Map(review.map((r) => [r.sport + "-" + r.row, r]));
if (followUp.size !== review.length) throw Error("Duplicate review row");

const links = z.array(
  z
    .object({
      sport: z.enum(["afl", "nrl"]),
      row: z.number().int().positive(),
      name: z.string(),
      team: z.string(),
      playerId: z.string().uuid(),
      verifiedPositions: z.array(z.string()).min(1).max(2),
      officialUrl: z.string().url(),
    })
    .strict(),
);
type Binding = z.infer<typeof links>[number];

// Offline compiler only. A name match is never an identity binding. New IDs
// come from the verified roster workflow, never a row number or generated key.
export function preparePool(input: Binding[] = []) {
  const pending = new Map<string, Binding>();
  const ids = new Set<string>();
  const seen = new Set<string>();
  for (const x of links.parse(input)) {
    const key = x.sport + "-" + x.row;
    if (pending.has(key) || !officialRosterSource(x.sport, x.officialUrl))
      throw Error("Duplicate or unverified binding " + key);
    pending.set(key, x);
  }
  const prepared = [];
  const queue = [];
  for (const entry of manifest.players) {
    const { sport, row, name, team, action } = entry;
    const key = sport + "-" + row;
    const identity = [sport, team, name].join("|");
    if (seen.has(identity)) throw Error("Duplicate roster entry " + identity);
    seen.add(identity);
    const palette = teamColours(sport, team);
    if (!palette) throw Error("Unrecognised club " + team);
    const binding = pending.get(key);
    const update = binding && followUp.get(key);
    if (
      update &&
      (update.decision !== "stage" || update.name !== name || update.team !== team)
    )
      throw Error("Held or mismatched review row " + key);
    const positions = update?.positions ?? entry.positions;
    let id = entry.playerId;
    if (binding && (action === "add" || action === "registry")) {
      if (
        (id && id !== binding.playerId) ||
        name !== binding.name ||
        team !== binding.team ||
        entry.sourceCheck === "outgoing" ||
        positions.join("/") !== binding.verifiedPositions.join("/")
      )
        throw Error("Resolve identity, club or position first " + key);
      id = binding.playerId;
      pending.delete(key);
    }
    if (id) {
      if (ids.has(id)) throw Error("Duplicate player ID " + key);
      ids.add(id);
    }
    if (!id || action === "review" || (action === "registry" && !binding)) {
      queue.push(entry);
      continue;
    }
    if (!positions.length && action !== "former" && action !== "development")
      throw Error("Missing position " + key);
    prepared.push({
      sport,
      id,
      name: entry.fromName ?? name,
      team,
      fromclub: entry.fromClub ?? team,
      positions,
      colour: palette.primary,
      accent: palette.accent,
      action,
      source: binding?.officialUrl ?? entry.correction ?? null,
    });
  }
  if (pending.size) throw Error("Binding does not match a candidate");
  return { prepared, queue };
}

// Generate a rollback rehearsal by default. The release operator reviews the
// exact rows and runs an approved transaction separately from this compiler.
export function rehearsalSql(input: Binding[] = []) {
  const { prepared } = preparePool(input);
  const digest = manifest.workbookSha256;
  if (!/^[a-f0-9]{64}$/.test(digest)) throw Error("Invalid workbook hash");
  const data = JSON.stringify(prepared);
  if (data.includes("$players$")) throw Error("Unexpected delimiter");
  return `begin;
select commercial_billing.lock_control();
select commercial_billing.lock_roster_issuance();
create temporary table reviewed_pool on commit drop as
select * from jsonb_to_recordset($players$${data}$players$)
 as v(sport text,id uuid,name text,team text,fromclub text,positions text[],colour text,accent text,action text,source text);
do $guard$
begin
 if exists(
    select from reviewed_pool r where cardinality(r.positions)>0 and not exists(
      select from commercial_billing.definitions d where d.sport=r.sport and d.player_id=r.id
      and d.snapshot->>'name'=r.name and d.snapshot->>'team'=r.fromclub
      and d.snapshot->'synthetic'='false'::jsonb
      and (r.action not in ('add','registry') or (d.approved and d.rarity='RARE'
        and nullif(trim(d.rights_reference),'') is not null
        and d.snapshot->>'position'=r.positions[1]
        and commercial_billing.roster_can_issue(d.sport,d.player_id)))
    )
 ) or exists(
    select from reviewed_pool r join commercial_billing.definitions d
      on d.sport=r.sport and d.player_id=r.id
    where d.snapshot->>'name' is distinct from r.name or d.snapshot->>'team' is distinct from r.fromclub
 ) then raise exception 'Player identity or approved inventory changed. Reconcile before release.'; end if;
 if exists(
   select from reviewed_pool r join commercial_billing.au_pool_2027 p
     on p.sport=r.sport and p.player_id=r.id
   where (p.club,p.positions,p.colour,p.accent,p.source_hash)
      is distinct from (r.team,r.positions,r.colour,r.accent,'${digest}'::text)
 ) or exists(
   select from reviewed_pool r join commercial_billing.au_pool_exclusions_2027 e
     on e.sport=r.sport and e.player_id=r.id
   where (e.reason,e.source_hash) is distinct from (r.action,'${digest}'::text)
 ) then raise exception 'Conflicting season data. Reconcile before release.'; end if;
end $guard$;
insert into commercial_billing.au_pool_2027(sport,player_id,club,positions,colour,accent,source_hash)
 select sport,id,team,positions,colour,accent,'${digest}' from reviewed_pool where cardinality(positions)>0 on conflict (sport,player_id) do nothing;
insert into commercial_billing.au_pool_exclusions_2027(sport,player_id,reason,source_hash)
 select sport,id,action,'${digest}' from reviewed_pool where action in ('former','development') on conflict (sport,player_id) do nothing;
select sport,action,count(*) from reviewed_pool group by sport,action order by 1,2;
rollback;`;
}
if (
  process.argv[1]
    ?.replaceAll("\\", "/")
    .endsWith("/australian-pool-2027/prepare.ts")
) {
  const file = process.argv[2];
  console.log(rehearsalSql(file ? JSON.parse(readFileSync(file, "utf8")) : []));
}
