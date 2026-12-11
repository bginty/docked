import { customerSportNames } from "./customer-sports";
import { z } from "zod";
import { safeSocialText } from "./community-social";
import type { AwardedCard } from "./pack-opening";

export const channels = {
  main: "Main Lounge",
  nfl: customerSportNames.nfl,
  afl: customerSportNames.afl,
  nrl: customerSportNames.nrl,
} as const;
export const channelSchema = z.enum(["main", "nfl", "afl", "nrl"]);
export type LoungeChannel = z.infer<typeof channelSchema>;
export const emojis = ["👍", "🔥", "🏆", "👏", "❤️", "😂", "⭐", "🤯", "🙌", "👀", "💪", "🎉"] as const;
export type OnlineMember = { avatarUrl?: string | null; chatPeer?: string | null; name: string; handle: string; room: LoungeChannel | null };
export type LoungePresence = {
  viewer: string;
  members: OnlineMember[];
  counts: Record<LoungeChannel | "lobby", number>;
};
const loungeText = z.string().trim()
  .refine(safeSocialText, "Unsupported control characters.")
  .refine(
    (value) =>
      !/(?:https?:\/\/|www\.|data:|<iframe|paypal\.me|payid|bank transfer|cashapp)/i.test(
        value,
      ),
    "Links, embedded media and off-platform transactions are unavailable in the Lounge.",
  );
export const messageText = loungeText.pipe(z.string().max(500));
export const companyAnnouncementText = loungeText.pipe(z.string().min(1));
export type CompanyAnnouncement = Pick<LoungeMessage, "id" | "created" | "body" | "reactions"> & { truncated: boolean };
export const messageInput = z
  .strictObject({
    channel: channelSchema,
    requestId: z.uuid(),
    asDocked: z.boolean().default(false),
    body: messageText,
    replyTo: z.uuid().nullable().default(null),
    cardId: z.uuid().nullable().default(null),
    expectedCardOwner: z.uuid().optional(),
  })
  .refine(
    (value) => Boolean(value.body || value.cardId),
    "Add a message or an owned card.",
  );
export const emojiInput = z.strictObject({
  messageId: z.uuid(),
  emoji: z.enum(emojis),
  selected: z.boolean(),
  asDocked: z.boolean().default(false),
});
export const loungeGuidelines = "locker-room-v1";
export type LoungeMessage = {
  id: string;
  announcement: boolean;
  important?: boolean;
  channel: LoungeChannel;
  displayName: string;
  handle?: string | null;
  profileId: string;
  avatarUrl?: string | null;
  ownOfficialPost?: boolean;
  created: string;
  body: string;
  replyTo: string | null;
  card: AwardedCard | null;
  reactions: { emoji: (typeof emojis)[number]; total: number; mine: boolean; mineAsDocked?: boolean }[];
};
export function eligibleAnnouncement(
  tier: string,
  preference: "off" | "anonymous" | "named",
  origin: "customer" | "test" | "reconciliation",
  revealed: boolean,
) {
  return (
    revealed &&
    origin === "customer" &&
    preference !== "off" &&
    ["LEGENDARY", "ICON"].includes(tier)
  );
}
export type LoungePreferences = {
  guidelines: string;
  announcement: "anonymous" | "off" | "named";
  replies: boolean;
  rare_pulls: boolean;
  community: boolean;
  company_alerts?: boolean;
  giveaways: boolean;
};
