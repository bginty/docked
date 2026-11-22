import { authClient } from "@/server/auth";
import { withCommunityActor } from "@/server/community-social";
import { channelSchema } from "@/core/locker-room";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: Request) {
  const ch = channelSchema.safeParse(
    new URL(request.url).searchParams.get("channel"),
  );
  if (process.env.DOCKED_LOCKER_ROOM !== "true" || !ch.success)
    return new Response(null, { status: 404 });
  const admitted = await withCommunityActor(
    "community_social",
    false,
    async (tx) => {
      const [r] = await tx`select private.enter_member_lounge(false) is not null ok`;
      return r.ok === true;
    },
    { scope: "lounge:connect", limit: 20 },
  ).catch(() => false);
  if (!admitted) return new Response(null, { status: 403 });
  const client = await authClient();
  if (!client) return new Response(null, { status: 503 });
  const token = (await client.auth.getSession()).data.session?.access_token;
  if (!token) return new Response(null, { status: 401 });
  await client.realtime.setAuth(token);
  const subscriptions = channelSchema.options.map((name) => ({
    name,
    channel: client.channel("lounge:" + name, { config: { private: true } }),
  }));
  const encoder = new TextEncoder();
  let close: () => void = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) {
      let ended = false;
      const write = (line: string) => {
        if (!ended) ctrl.enqueue(encoder.encode(line));
      };
      const timer = setTimeout(() => close(), 50000);
      const pulse = setInterval(() => write(": heartbeat\n\n"), 15000);
      close = () => {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        clearInterval(pulse);
        request.signal.removeEventListener("abort", close);
        void client.removeAllChannels().catch(() => {});
        try {
          ctrl.close();
        } catch {
          /* Browser cancelled the stream. */
        }
      };
      if (request.signal.aborted) {
        close();
        return;
      }
      request.signal.addEventListener("abort", close, { once: true });
      write("retry: 3000\n\n");
      let joined = 0;
      for (const { name, channel } of subscriptions) {
        channel.on("broadcast", { event: "changed" }, () => {
          write(name === ch.data ? "data: changed\n\n" : "data: unread\n\n");
        }).subscribe((state) => {
          if (state === "SUBSCRIBED" && ++joined === subscriptions.length) {
            write("data: ready\n\n");
          } else if (state === "CHANNEL_ERROR" || state === "TIMED_OUT" || state === "CLOSED") {
            close();
          }
        });
      }
    },
    cancel() {
      close();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "private, no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
