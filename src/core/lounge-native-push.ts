import { productName } from "../brand/customer-brand";
import { z } from "zod";
import { directAlertHref } from "./direct-chat-link";
import { tradeAlertLink } from "./trade-alert-link";

export const nativeRegistration = z.discriminatedUnion("provider", [
  z.strictObject({
    provider: z.literal("apns"),
    token: z
      .string()
      .regex(/^(?:[0-9a-f]{2}){32,100}$/i)
      .transform((s) => s.toLowerCase()),
  }),
  z.strictObject({
    provider: z.literal("fcm"),
    token: z.string().regex(/^[A-Za-z0-9_:\-]{30,1024}$/),
  }),
]);
export type NativeRegistration = z.infer<typeof nativeRegistration>;
const replyTarget = z.object({
  channel: z.enum(["main", "nfl", "afl", "nrl"]),
  message: z.uuid(),
  kind: z.string().optional(),
  room: z.uuid().optional(),
  peer: z.uuid().optional(),
});
export type ReplyTarget = z.infer<typeof replyTarget>;
export function loungePushCopy(category: string) {
  switch (category) {
    case "lounge-direct": return { title: "New direct message", body: "Open My chats to read it.", kind: "lounge-direct" };
    case "market-chat": return { title: `New ${productName} trade message`, body: "Open My chats to read your message.", kind: "market-chat" };
    case "market-offer": return { title: `New ${productName} card offer`, body: "Open My chats to review the offer.", kind: "market-offer" };
    case "giveaway": return { title: `${productName} giveaways & offers`, body: "Open the Main Lounge to see the latest offer.", kind: "lounge-giveaway" };
    case "community": return { title: `${productName} company announcement`, body: "Read the update in Company announcements.", kind: "lounge-community" };
    case "mention": return { title: `${productName} Locker Room`, body: "You were mentioned in the Lounge.", kind: "lounge-mention" };
    default: return { title: `${productName} Locker Room`, body: "Someone replied to your message.", kind: "lounge-reply" };
  }
}
export function nativeReplyHref(data: unknown) {
  if (z.object({ kind: z.literal("lounge-direct") }).safeParse(data).success) {
    const direct = z.object({ peer: z.uuid(), message: z.uuid() }).safeParse(data);
    return direct.success ? directAlertHref(direct.data.peer)! : "/fantasy/social?view=chats";
  }
  const offer = z.object({ kind: z.enum(["market-offer", "market-chat"]), room: z.uuid(), message: z.uuid().optional() }).safeParse(data);
  if (offer.success) {
    return tradeAlertLink(offer.data.room, offer.data.message)!;
  }
  const target = replyTarget.safeParse(data);
  if (!target.success) return "/fantasy/social";
  const { channel, message } = target.data;
  return (
    "/fantasy/social?" +
    new URLSearchParams({ channel: target.data.kind === "lounge-community" ? "announcements" : channel, focus: message }) +
    "#message-" +
    message
  );
}
export function nativeEndpoint(registration: NativeRegistration) {
  return "native:" + registration.provider + ":" + registration.token;
}
export function readNativeEndpoint(value: string) {
  const parts = /^native:(apns|fcm):(.+)$/.exec(value);
  if (!parts) return null;
  const result = nativeRegistration.safeParse({
    provider: parts[1],
    token: parts[2],
  });
  return result.success ? result.data : null;
}
