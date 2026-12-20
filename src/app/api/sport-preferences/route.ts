import { boundedCommunityBody } from "@/core/community-social";
import { publicCustomersEnabled } from "@/core/public-customer";
import { authClient, requireIdentity, sameOrigin } from "@/server/auth";
import { db, rateLimit } from "@/server/db";
import { publicSportAccess } from "@/server/public-gameplay";
import { permittedBetaSports } from "@/server/sports-private-beta";
import {
  accountSportPreferences,
  preferenceChanges,
  preferencePatch,
} from "@/server/sport-preferences";

const headers = { "Cache-Control": "private, no-store" };
const fail = (status: number) => new Response(null, { status, headers });

export async function POST(request: Request) {
  if (!sameOrigin(request)) return fail(403);
  let body: unknown;
  try {
    body = JSON.parse(
      new TextDecoder().decode(await boundedCommunityBody(request, 1024)),
    );
  } catch {
    return fail(400);
  }
  const patch = preferencePatch.safeParse(body);
  if (!patch.success) return fail(400);
  try {
    const who = await requireIdentity();
    // This is a precondition against queued writes after switching accounts,
    // never an identifier used to choose whose account gets updated.
    if (who.user.id !== patch.data.accountId) return fail(403);
    if (!(await rateLimit(`sport-preferences:${who.user.id}`, 60)))
      return fail(429);
    const allowed = publicCustomersEnabled()
      ? await db().begin((tx) => publicSportAccess(tx, who))
      : ["nfl", ...(await permittedBetaSports(who))];
    const changes = preferenceChanges(who.user, allowed, patch.data);
    if (changes.status === 403) return fail(403);
    if (changes.status === 409 || Object.keys(changes.updates).length === 0)
      return Response.json(
        { sportPreferences: changes.current },
        { status: changes.status, headers },
      );
    // Use the caller's own verified session. No service role, arbitrary user
    // lookup or client-controlled metadata keys are involved.
    const client = await authClient("metadata-only");
    if (!client) return fail(401);
    const { data, error } = await client.auth.updateUser({
      data: changes.updates,
    });
    if (error || data.user?.id !== who.user.id) return fail(503);
    const sportPreferences = accountSportPreferences(data.user, allowed);
    return Response.json({ sportPreferences }, { headers });
  } catch (error) {
    if (error instanceof Error && error.message === "Authentication required")
      return fail(401);
    if (error instanceof Error && error.message === "Privileged MFA required")
      return fail(403);
    return fail(503);
  }
}
