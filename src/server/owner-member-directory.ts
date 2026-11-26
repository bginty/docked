import "server-only";
import { z } from "zod";
import { requireRole } from "./auth";
import { db, rateLimit } from "./db";

const filter = z
  .object({
    q: z.string().trim().max(120).default(""),
    before: z.iso.datetime({ precision: 6 }).optional(),
    id: z.uuid().optional(),
  })
  .refine((v) => Boolean(v.before) === Boolean(v.id));

type DirectoryEntry = {
  member_id: string;
  display_name: string | null;
  handle: string | null;
  joined: string;
  account_status: string;
  has_profile: boolean;
};

export async function ownerMemberDirectory(input: unknown) {
  const actor = await requireRole(["owner"]);
  if (process.env.DOCKED_BETA_STAGING === "true")
    throw Error("Public directory unavailable");
  const { q, before, id } = filter.parse(input);
  if (!(await rateLimit(`owner-directory:${actor.user.id}`, 40, 60)))
    throw Error("Directory rate limit");
  const rows = await db().begin(async (tx) => {
    await tx`select set_config('request.jwt.claim.sub',${actor.user.id},true),set_config('request.jwt.claims',${JSON.stringify({ sub: actor.user.id, session_id: actor.sessionId, aal: actor.aal })},true)`;
    return tx<
      DirectoryEntry[]
    >`select * from private.owner_member_directory(${q},${before ?? null}::timestamptz,${id ?? null}::uuid)`;
  });
  return { members: rows.slice(0, 20), more: rows.length > 20, q };
}
