import { observeAction } from "@/server/founder-signal";
import { hasCoreCompetition } from "@/core/competition-display";
import { publishedAverages } from "@/server/published-player-averages";
import { z } from "zod";
import { commercialRuntime } from "@/server/commercial-runtime";
import { requireIdentity, sameOrigin } from "@/server/auth";
import { db, rateLimit } from "@/server/db";
import { publicCustomersEnabled } from "@/core/public-customer";
import { boundedCommunityBody } from "@/core/community-social";
import { gridironEnabled, gridironSeason, gridironWeek } from "@/core/gridiron-rounds";

const query = z
  .object({
    sport: z.enum(["nfl", "afl", "nrl"]),
    mode: z.enum(["SALARY_CAP", "OPEN", "CORE_ONLY"]),
    week: gridironWeek.optional(),
    view: z.literal("editor").optional(),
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
  const { week } = params.data;
  if (params.data.mode === "CORE_ONLY" && !hasCoreCompetition(params.data.sport))
    return new Response(null, { status: 404, headers });
  if (week !== undefined && (params.data.sport !== "nfl" || !gridironEnabled()))
    return new Response(null, { status: 404, headers });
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
      if (week !== undefined && !input && params.data.view === "editor") {
        const [row] = await tx`select public_gameplay.gridiron_team(${gridironSeason},${week},${params.data.mode},null,null) team,
          private.gridiron_has_saved_team(${gridironSeason},${week},${params.data.mode}) entered`;
        return row.entered
          ? row.team
          : { ...row.team, previousSelections: row.team.selections, selections: [] };
      }
      const [row] = week !== undefined
        ? await tx`select public_gameplay.gridiron_team(${gridironSeason},${week},${params.data.mode},${input?.revision ?? null}::int,${input ? tx.json(input.selections) : null}::jsonb) team`
        : await tx`select public_gameplay.personal_team(${params.data.sport},${params.data.mode},${input?.revision ?? null}::int,${input ? tx.json(input.selections) : null}::jsonb) team`;
      return row.team;
    });
    if (input?.selections.length && result?.selections?.length) observeAction(req, who.user.id, "Team", params.data.sport);
    if (
      !save &&
      result.cards.length &&
      process.env.DOCKED_COMMERCIAL_SERVICE === "true"
    ) {
      // Eligibility comes exclusively from personal_team. Decorate those copies
      // from their issued snapshots; a display lookup never submits a lineup.
      try {
        const ids = result.cards.map((card: { id: string }) => card.id);
        const { ledger } = await commercialRuntime();
        const art = await ledger.sql`select c.id, face->>'team' as team,
        face->>'colour' as colour, face->>'accentColour' as "accentColour",
        face->'verifiedJerseyNumber' as "verifiedJerseyNumber", d.lifetime_cap as max_supply
        from commercial_billing.cards c join commercial_billing.definitions d on d.id=c.definition
        join commercial_billing.packs p on p.id=c.pack
        cross join lateral commercial_billing.season_face(d.sport,d.player_id,d.snapshot) as season(face)
        where c.owner_id=${who.user.id} and d.sport=${params.data.sport}
        and c.id=any(${ids}::uuid[]) and p.opened_at is not null`;
        const artwork = new Map(art.map(({ id, ...face }) => [id, face]));
        result.cards = result.cards.map((card: { id: string }) => ({
          ...card,
          ...artwork.get(card.id),
        }));
      } catch {
        // The private draft can still render its verified names, tiers and serials.
        console.warn("Personal team artwork unavailable");
      }
    }
    const averages = publishedAverages(params.data.sport);
    result.cards = result.cards.map((card: { player_id: string }) => ({
      ...card,
      averageScore: averages[card.player_id] ?? null,
    }));
    return Response.json(result, { headers });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    if (msg === "Player locked")
      return Response.json({ code: "PLAYER_LOCKED" }, { status: 409, headers });
    if (msg === "Round locked")
      return Response.json({ code: "ROUND_LOCKED" }, { status: 409, headers });
    if (msg === "Copy used in other lineup")
      return Response.json(
        { code: "COPY_IN_OTHER_LINEUP" },
        { status: 409, headers },
      );
    const status =
      error instanceof z.ZodError || error instanceof SyntaxError
        ? 400
        : msg === "Team changed"
          ? 409
          : msg === "Authentication required"
            ? 401
            : msg.startsWith("Invalid cards") || msg === "Seven positions required"
              ? 422
              : /required|unavailable|ineligible|denied/i.test(msg)
                ? 403
                : 503;
    return new Response(null, { status, headers });
  }
}
export const GET = (req: Request) => team(req, false);
export const POST = (req: Request) => team(req, true);
