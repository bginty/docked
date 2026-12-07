import { requireIdentity } from "@/server/auth";
import { db, rateLimit } from "@/server/db";
import { publicCustomersEnabled } from "@/core/public-customer";
import { publishedAverages } from "@/server/published-player-averages";
import type { BoardPlayer } from "@/core/gridiron-rounds";
import {
  gridironEnabled,
  gridironMode,
  gridironSeason,
  gridironWeek,
} from "@/core/gridiron-rounds";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
export async function GET(req: Request) {
  if (!gridironEnabled() || !publicCustomersEnabled())
    return new Response(null, { status: 404, headers });
  const query = new URL(req.url).searchParams;
  const mode = gridironMode.safeParse(query.get("mode"));
  const week = gridironWeek.nullable().safeParse(query.get("week"));
  if (!mode.success || !week.success)
    return new Response(null, { status: 400, headers });
  try {
    const who = await requireIdentity();
    if (!(await rateLimit("gridiron-rounds:" + who.user.id, 40, 60)))
      return new Response(null, { status: 429, headers });
    const data = await db().begin(async (tx) => {
      await tx`select set_config('request.jwt.claim.sub',${who.user.id},true),set_config('request.jwt.claims',${JSON.stringify({ sub: who.user.id, session_id: who.sessionId, aal: who.aal })},true),set_config('docked.public_gameplay','enabled',true)`;
      const [row] =
        await tx`select public_gameplay.gridiron_board(${gridironSeason},${week.data}::int,${mode.data}) as board`;
      return row.board;
    });
    const averages = publishedAverages("nfl");
    return Response.json(
      {
        ...data,
        players: data.players?.map(
          ({ player, ...slot }: BoardPlayer & { player: string }) => ({
            ...slot,
            averageScore: averages[player] ?? null,
          }),
        ),
      },
      { headers },
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    return new Response(null, {
      status:
        msg === "Authentication required"
          ? 401
          : /Sport unavailable|ineligible|access required/i.test(msg)
            ? 403
            : 503,
      headers,
    });
  }
}
