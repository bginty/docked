import "server-only";
import { z } from "zod";
import { requireRole } from "./auth";
import { db, rateLimit } from "./db";
import { setCommunityClaims } from "./community-social";

const dates = z.object({
  revision: z.number().int().nonnegative(),
  enabled: z.boolean(),
  start: z.iso.date().nullable(),
  end: z.iso.date().nullable(),
}).strict();
export type MarketPeriod = {
  revision: number;
  enabled: boolean;
  first_day: string | null;
  last_day: string | null;
  is_open: boolean;
};

export async function ownerMarketPeriod(change?: z.infer<typeof dates>) {
  const who = await requireRole(["owner"]);
  if (who.aal !== "aal2" || process.env.DOCKED_BETA_STAGING === "true" ||
      process.env.DOCKED_COMMERCIAL_MARKETPLACE !== "true") throw Error("Commercial Owner access required");
  const edit = change === undefined ? null : dates.parse(change);
  if (edit && !(await rateLimit("owner-market-period:" + who.user.id, 20, 60))) throw Error("Please retry shortly");
  return db().begin(async tx => {
    await setCommunityClaims(tx, who);
    const [row] = await tx`select private.owner_market_period('swaps',${edit?.revision ?? null}::integer,
      ${edit?.enabled ?? null}::boolean,${edit?.start ?? null}::date,${edit?.end ?? null}::date) as period`;
    return row.period as MarketPeriod;
  });
}
