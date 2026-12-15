import { productName } from "@/brand/customer-brand";
import { z } from "zod";
import { usernameSearch } from "@/core/direct-chats";
import { directInbox, directThread, findChatMembers, markDirectSeen, sendDirectMessage } from "@/server/direct-chats";
import { channelSchema, emojis } from "@/core/locker-room";
import { boundedCommunityBody } from "@/core/community-social";
import { memberAccessFailure } from "@/core/member-access-recovery";
import { sameOrigin } from "@/server/auth";
import {
  loungeHistory,
  loungeCardDraftStatus,
  loungeReactors,
  loungeUnread,
  visitLounge,
  markLoungeRead,
  loungeSafety,
  recordRareReveal,
  reactInLounge,
  saveLoungePreferences,
  sendLoungeMessage,
} from "@/server/locker-room";

const reply = (value: unknown, status = 200) =>
  Response.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
function failure(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const kind = memberAccessFailure(error);
  if (message === "Chat unavailable") return reply({ error: "This chat is unavailable." }, 403);
  if (message === "Mention up to five members per message")
    return reply({ error: message }, 400);
  if (message === "Docked identity unavailable")
    return reply({ error: `Your account cannot post or react as ${productName}.` }, 403);
  if (message === "Lounge closed")
    return reply({ error: "Lounge unavailable." }, 404);
  if (kind === "authentication") return reply({ error: "Sign in again." }, 401);
  if (kind === "permission" || kind === "mfa")
    return reply({ error: "Lounge access unavailable." }, 403);
  if (message === "Action rate limit" || message === "Repeated message")
    return reply({ error: "Please wait before posting again." }, 429);
  if (
    error instanceof z.ZodError ||
    [
      "Only your opened cards can be attached",
      "Request conflict",
      "Card unavailable in this channel",
      "Message unavailable",
    ].includes(message)
  )
    return reply(
      { error: "Check the message, selected channel and card." },
      400,
    );
  return reply(
    { error: "Lounge unavailable. Check your connection and try again." },
    503,
  );
}
export async function GET(req: Request) {
  try {
    const q = new URL(req.url).searchParams;
    if (q.get("scope") === "direct-search") return reply(await findChatMembers(usernameSearch.parse(q.get("q"))));
    if (q.get("scope") === "direct-inbox" || q.get("scope") === "direct-thread") {
      const before = q.has("before") ? z.uuid().parse(q.get("before")) : undefined;
      return reply(q.get("scope") === "direct-inbox" ? await directInbox(before) : await directThread(z.uuid().parse(q.get("peer")), before));
    }
    if (q.get("scope") === "card-draft") {
      return reply(await loungeCardDraftStatus(z.uuid().parse(q.get("card")), z.uuid().parse(q.get("intent"))));
    }
    if (q.get("scope") === "unread") return reply(await loungeUnread());
    if (q.get("scope") === "reactions") {
      return reply(await loungeReactors(z.uuid().parse(q.get("message")),
        z.enum(emojis).parse(q.get("emoji")), q.has("after") ? z.uuid().parse(q.get("after")) : undefined));
    }
    const channel = channelSchema.parse(q.get("channel") ?? "main");
    const before =
      q.has("before") || q.has("id")
        ? {
            created: z.iso.datetime().parse(q.get("before")),
            id: z.uuid().parse(q.get("id")),
          }
        : undefined;
    return reply(
      await loungeHistory(
        channel,
        before,
        q.has("focus") ? z.uuid().parse(q.get("focus")) : undefined,
      ),
    );
  } catch (e) {
    return failure(e);
  }
}
export async function POST(req: Request) {
  if (!sameOrigin(req)) return reply({ error: "Invalid origin." }, 403);
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
    return reply({ error: "JSON required." }, 415);
  try {
    const body = z
      .strictObject({
        action: z.enum([
          "send",
          "direct-message",
          "direct-seen",
          "reaction",
          "preferences",
          "reveal",
          "safety",
          "seen",
          "presence",
        ]),
        input: z.unknown(),
      })
      .parse(
        JSON.parse(
          new TextDecoder().decode(await boundedCommunityBody(req, 5000)),
        ),
      );
    if (body.action === "presence") {
      const visit = z.strictObject({ channel: channelSchema.nullable() }).parse(body.input);
      return reply(await visitLounge(visit.channel));
    }
    if (body.action === "send")
      return reply({ id: await sendLoungeMessage(body.input) });
    if (body.action === "direct-seen") return reply(await markDirectSeen(body.input));
    if (body.action === "direct-message") return reply(await sendDirectMessage(body.input));
    if (body.action === "seen") await markLoungeRead(body.input);
    else if (body.action === "reveal") await recordRareReveal(body.input);
    else if (body.action === "safety") await loungeSafety(body.input);
    else if (body.action === "reaction") await reactInLounge(body.input);
    else await saveLoungePreferences(body.input);
    return reply({ ok: true });
  } catch (e) {
    return failure(e);
  }
}
