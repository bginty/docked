import { z } from "zod";
import { cardStatisticsSeason } from "@/core/season-card-summary";
import { memberAccessFailure } from "@/core/member-access-recovery";
import {
  memberCommercial,
  CommercialRateLimit,
} from "@/server/member-commercial";
import { publishedCardSummary } from "@/server/published-player-averages";

const query = z
  .object({
    sport: z.enum(["nfl", "afl", "nrl"]),
    player: z.string().regex(/^[A-Za-z0-9:._-]{1,120}$/),
  })
  .strict();
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };
export async function GET(req: Request) {
  const params = query.safeParse(
    Object.fromEntries(new URL(req.url).searchParams),
  );
  if (!params.success) return new Response(null, { status: 400, headers });
  try {
    await memberCommercial("read");
    return Response.json(
      {
        season: cardStatisticsSeason,
        summary: publishedCardSummary(params.data.sport, params.data.player),
      },
      { headers },
    );
  } catch (error) {
    const kind = memberAccessFailure(error);
    const status =
      error instanceof CommercialRateLimit
        ? 429
        : kind === "authentication"
          ? 401
          : kind === "permission" || kind === "mfa"
            ? 403
            : 503;
    return new Response(null, { status, headers });
  }
}
