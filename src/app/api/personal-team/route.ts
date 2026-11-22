import { z } from "zod";
import { requireIdentity, sameOrigin } from "@/server/auth";
import { db, rateLimit } from "@/server/db";
import { publicCustomersEnabled } from "@/core/public-customer";
import { boundedCommunityBody } from "@/core/community-social";

const query = z
  .object({
    sport: z.enum(["nfl", "afl", "nrl"]),
    mode: z.enum(["SALARY_CAP", "OPEN"]),
  })
  .strict();
const draft = z
  .object({
    revision: z.number().int().nonnegative(),
    selections: z
      .array(
        z.object({ slot: z.string().min(1).max(16), card: z.uuid() }).strict(),
      )
      .max(22),
  })
  .strict();
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
async function team(req: Request, save: boolean) {
  if (!publicCustomersEnabled() || (save && !sameOrigin(req)))
    return new Response(null, { status: 403, headers });
  const params = query.safeParse(
    Object.fromEntries(new URL(req.url).searchParams),
  );
  if (!params.success) return new Response(null, { status: 400, headers });
  try {
    const who = await requireIdentity();
    if (!(await rateLimit("personal-team:" + who.user.id, 40, 60)))
      return new Response(null, { status: 429, headers });
    const input = save
      ? draft.parse(
          JSON.parse(
            new TextDecoder().decode(await boundedCommunityBody(req, 8192)),
          ),
        )
      : null;
    const result = await db().begin(async (tx) => {
      await tx`select set_config('request.jwt.claim.sub',${who.user.id},true),set_config('request.jwt.claims',${JSON.stringify({ sub: who.user.id, session_id: who.sessionId, aal: who.aal })},true),set_config('docked.public_gameplay','enabled',true)`;
      const [row] =
        await tx`select public_gameplay.personal_team(${params.data.sport},${params.data.mode},${input?.revision ?? null}::int,${input ? tx.json(input.selections) : null}::jsonb) team`;
      return row.team;
    });
    return Response.json(result, { headers });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    const status =
      error instanceof z.ZodError || error instanceof SyntaxError
        ? 400
        : msg === "Team changed"
          ? 409
          : msg === "Authentication required"
            ? 401
            : msg.startsWith("Invalid cards")
              ? 422
              : /required|unavailable|ineligible|denied/i.test(msg)
                ? 403
                : 503;
    return new Response(null, { status, headers });
  }
}
export const GET = (req: Request) => team(req, false);
export const POST = (req: Request) => team(req, true);
