import "server-only";
import type { TransactionSql } from "postgres";
import { z } from "zod";
import { publicCustomersEnabled, isPublicSport } from "@/core/public-customer";
import {
  sandboxCommand,
  sandboxRecommendation,
  type SandboxState,
} from "@/core/sport-sandbox";
import { rosterCardMetadata } from "@/core/roster-card-metadata";
import { sportStandingRounds } from "@/core/sport-standings";
import { requireIdentity } from "./auth";
import { db, rateLimit } from "./db";
import { accountSportPreferences } from "./sport-preferences";

const command = sandboxCommand.extend({ sport: z.enum(["nfl", "afl", "nrl"]) });
const naming = z
  .object({
    action: z.literal("name_team"),
    payload: z.object({ name: z.string().trim().min(2).max(40) }).strict(),
    request_id: z.uuid(),
  })
  .strict();
export async function publicSportAccess(
  tx: TransactionSql,
  who: Awaited<ReturnType<typeof requireIdentity>>,
) {
  if (!publicCustomersEnabled()) throw Error("Public gameplay unavailable");
  await tx`select set_config('request.jwt.claim.sub',${who.user.id},true),set_config('request.jwt.claims',${JSON.stringify({ sub: who.user.id, session_id: who.sessionId, aal: who.aal })},true),set_config('docked.public_gameplay','enabled',true)`;
  return (await tx`select public_gameplay.capabilities() allowed`)[0]
    .allowed as string[];
}

export async function publicGameplay(
  sport?: string | null,
  input?: unknown,
  standingsOnly = false,
) {
  if (!publicCustomersEnabled()) throw Error("Public gameplay unavailable");
  if (sport != null && !isPublicSport(sport)) throw Error("Sport unavailable");
  const who = await requireIdentity();
  if (!(await rateLimit(`public-gameplay:${who.user.id}`, 40, 60)))
    throw Error("Please wait before retrying");
  return db().begin(async (tx) => {
    const allowed = await publicSportAccess(tx, who);
    if (!sport)
      return {
        allowed,
        sportPreferences: accountSportPreferences(who.user, allowed),
      };
    if (!allowed.includes(sport)) throw Error("Sport unavailable");
    const read = async () => {
      const state = (
        await tx`select public_gameplay.read_state(${sport}) state`
      )[0].state as SandboxState;
      const decorate = <T extends SandboxState["cards"][number]>(
        card: T,
      ): T => ({
        ...card,
        ...rosterCardMetadata(
          card.canonical_player_id ?? card.player_id,
          sport,
          card.team ?? "",
        ),
      });
      state.cards = state.cards.map(decorate);
      state.entries = state.entries.map((e) => ({
        ...e,
        snapshot: e.snapshot.map(decorate),
      }));
      return state;
    };
    if (standingsOnly) {
      const [row] =
        await tx`select to_jsonb(public_gameplay.ranked_round_ids(${sport})) ids`;
      const ids = new Set<string>(row.ids as string[]);
      const state = ids.size ? await read() : null;
      if (state) state.competitions = state.competitions.filter((c) => ids.has(c.id));
      const rounds = state ? sportStandingRounds(state) : [];
      if (sport === "nfl") return { rounds };
      // Keep joins between drafts and official results local to this response.
      // Never pass member IDs to the Australian leaderboard as row keys.
      const entrants = new Map<string, number>();
      for (const r of rounds) for (const row of r.rows) {
        if (!entrants.has(row.key)) entrants.set(row.key, entrants.size + 1);
        row.key = "entry-" + entrants.get(row.key);
      }
      const [projection] = await tx`select public_gameplay.australian_participants(${sport},${[...entrants.keys()]}::uuid[]) as participants`;
      return { rounds, participants: projection.participants };
    }
    if (input !== undefined) {
      const name = naming.safeParse(input);
      if (name.success)
        await tx`select public_gameplay.name_team(${name.data.payload.name},${name.data.request_id}::uuid)`;
      else {
        const cmd = command.parse(input);
        if (cmd.sport !== sport) throw Error("Sport context changed");
        if (cmd.action === "auto_select") {
          const state = await read();
          return {
            state,
            recommendation: sandboxRecommendation(state, cmd.competition_id),
          };
        }
        await tx`select public_gameplay.command(${sport},${cmd.action},${tx.json({ competition_id: cmd.competition_id, revision: cmd.revision, selections: cmd.selections })}::jsonb,${cmd.request_id}::uuid)`;
      }
    }
    return { state: await read() };
  });
}
