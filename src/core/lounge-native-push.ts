import { z } from "zod";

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
});
export type ReplyTarget = z.infer<typeof replyTarget>;
export function loungePushCopy(giveaway: boolean) {
  return giveaway
    ? { title: "Docked giveaways & offers", body: "Open the Main Lounge to see the latest offer.", kind: "lounge-giveaway" }
    : { title: "Docked Locker Room", body: "Someone replied to your message.", kind: "lounge-reply" };
}
export function nativeReplyHref(data: unknown) {
  const target = replyTarget.safeParse(data);
  if (!target.success) return "/fantasy/social";
  const { channel, message } = target.data;
  return (
    "/fantasy/social?" +
    new URLSearchParams({ channel, focus: message }) +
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
