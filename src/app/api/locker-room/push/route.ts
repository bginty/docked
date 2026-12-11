import { z } from "zod";
import { sameOrigin } from "@/server/auth";
import { boundedCommunityBody } from "@/core/community-social";
import { withCommunityActor } from "@/server/community-social";
import { pushSubscriptionSchema } from "@/core/web-push";
import { nativeEndpoint, nativeRegistration } from "@/core/lounge-native-push";
import { nativeSenderReady } from "@/server/lounge-native-push";
function nativeAvailable(provider: "fcm" | "apns") {
  return process.env.DOCKED_LOUNGE_PUSH === "true" && Boolean(process.env.LOUNGE_PUSH_DATABASE_URL && process.env.CRON_SECRET) && nativeSenderReady(provider);
}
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
function offerTopic(request: Request) {
  return ["market-offer", "market-chat"].includes(new URL(request.url).searchParams.get("topic") ?? "");
}
export async function GET(request: Request) {
  if ((offerTopic(request) ? process.env.DOCKED_MARKET_CONVERSATIONS : process.env.DOCKED_LOCKER_ROOM) !== "true")
    return new Response(null, { status: 404, headers });
  try {
    return await withCommunityActor("community_social", false, async (tx) => {
      const [a] = offerTopic(request)
        ? await tx`select private.active_member_session() allowed`
        : await tx`select private.lounge_actor(false) is not null allowed`;
      if (!a.allowed) return new Response(null, { status: 403, headers });
      return Response.json(
        {
          available: configured(),
          fcm: nativeAvailable("fcm"),
          apns: nativeAvailable("apns"),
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
  const offers = offerTopic(request);
  if ((offers ? process.env.DOCKED_MARKET_CONVERSATIONS : process.env.DOCKED_LOCKER_ROOM) !== "true" || !sameOrigin(request))
    return new Response(null, { status: 403, headers });
  try {
    const q = z
      .strictObject({
        action: z.enum(["enable", "disable", "status"]),
        subscription: z.union([pushSubscriptionSchema, nativeRegistration]),
      })
      .parse(
        JSON.parse(
          new TextDecoder().decode(await boundedCommunityBody(request, 5000)),
        ),
      );
    const subscription = q.subscription;
    const native = "provider" in subscription;
    const action = new URL(request.url).searchParams.get("topic") === "market-chat" ? `chat-${q.action}` : q.action;
    if (q.action === "enable" && !(native ? nativeAvailable(subscription.provider) : configured()))
      return new Response(null, { status: 503, headers });
    return await withCommunityActor(
      "community_social",
      false,
      async (tx) => {
        const [r] = new URL(request.url).searchParams.get("topic") === "direct-chat"
          ? await tx`select private.lounge_direct_device(${native ? nativeEndpoint(subscription) : subscription.endpoint},${tx.json(native ? {} : subscription.keys)},${q.action}) enabled`
          : offers
          ? await tx`select private.market_offer_device(${native ? nativeEndpoint(subscription) : subscription.endpoint},${tx.json(native ? {} : subscription.keys)},${action}) enabled`
          : native
          ? await tx`select private.lounge_native_reply_device(${nativeEndpoint(subscription)},${q.action}) enabled`
          : await tx`select private.lounge_device(${subscription.endpoint},${tx.json(subscription.keys)},${q.action}) enabled`;
        return Response.json({ enabled: r.enabled }, { headers });
      },
      q.action === "status"
        ? { scope: "lounge:device-status", limit: 30 }
        : { scope: "lounge:device", limit: 10 },
    );
  } catch {
    return Response.json(
      { error: "Device settings unavailable." },
      { status: 403, headers },
    );
  }
}
