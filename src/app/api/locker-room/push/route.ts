import { z } from "zod";
import { sameOrigin } from "@/server/auth";
import { boundedCommunityBody } from "@/core/community-social";
import { withCommunityActor } from "@/server/community-social";
import { pushSubscriptionSchema } from "@/core/web-push";
const headers = { "Cache-Control": "private, no-store" };
function configured() {
  return (
    process.env.DOCKED_LOUNGE_PUSH === "true" &&
    Boolean(
      process.env.WEB_PUSH_VAPID_PUBLIC_KEY &&
      process.env.WEB_PUSH_VAPID_PRIVATE_KEY &&
      process.env.WEB_PUSH_VAPID_SUBJECT &&
      process.env.LOUNGE_PUSH_DATABASE_URL &&
      process.env.CRON_SECRET,
    )
  );
}
export async function GET() {
  if (process.env.DOCKED_LOCKER_ROOM !== "true")
    return new Response(null, { status: 404, headers });
  try {
    return await withCommunityActor("community_social", false, async (tx) => {
      const [a] =
        await tx`select private.lounge_actor(false) is not null allowed`;
      if (!a.allowed) return new Response(null, { status: 403, headers });
      return Response.json(
        {
          available: configured(),
          publicKey: configured()
            ? process.env.WEB_PUSH_VAPID_PUBLIC_KEY
            : null,
        },
        { headers },
      );
    });
  } catch {
    return new Response(null, { status: 403, headers });
  }
}
export async function POST(request: Request) {
  if (process.env.DOCKED_LOCKER_ROOM !== "true" || !sameOrigin(request))
    return new Response(null, { status: 403, headers });
  try {
    const q = z
      .strictObject({
        action: z.enum(["enable", "disable", "status"]),
        subscription: pushSubscriptionSchema,
      })
      .parse(
        JSON.parse(
          new TextDecoder().decode(await boundedCommunityBody(request, 5000)),
        ),
      );
    if (q.action === "enable" && !configured())
      return new Response(null, { status: 503, headers });
    return await withCommunityActor(
      "community_social",
      false,
      async (tx) => {
        const [r] =
          await tx`select private.lounge_device(${q.subscription.endpoint},${tx.json(q.subscription.keys)},${q.action}) enabled`;
        return Response.json({ enabled: r.enabled }, { headers });
      },
      { scope: "lounge:device", limit: 10 },
    );
  } catch {
    return Response.json(
      { error: "Device settings unavailable." },
      { status: 403, headers },
    );
  }
}
