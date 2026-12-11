import { z } from "zod";
import type { ChatFace } from "./chat-avatar";
import { messageText } from "./locker-room";

export const conversationInput = z.discriminatedUnion("kind", [
  z.strictObject({kind: z.literal("swap-chat"), offer: z.uuid()}),
  z.strictObject({
    kind: z.literal("message"),
    listing: z.uuid(),
    room: z.uuid().optional(),
    request: z.uuid(),
    body: messageText.refine((text) => text.length > 0),
    suggestedPrice: z.number().int().positive().max(1_000_000_000).optional(),
  }),
  z.strictObject({
    kind: z.literal("price"),
    room: z.uuid(),
    request: z.uuid(),
    price: z.number().int().positive().max(1_000_000_000),
    revision: z.number().int().positive(),
  }),
  z.strictObject({
    kind: z.literal("withdraw"),
    room: z.uuid(),
    request: z.uuid(),
  }),
  z.strictObject({
    kind: z.enum(["report", "block"]),
    message: z.uuid(),
    reason: z.enum(["spam", "scam", "harassment", "privacy", "other"]),
  }),
]);
export type ConversationInput = z.infer<typeof conversationInput>;
export function priceSuggestionText(amount: number) {
  return `Would you accept ${amount.toLocaleString("en-AU")} Docked Credits for this card?`;
}
export interface MarketConversation {
  id: string;
  listing: string;
  name: string;
  serial: number;
  selling: boolean;
  otherName: string;
  avatarUrl?: string | null;
  sport: "afl" | "nfl" | "nrl";
  asking: number;
  revision: number;
  open: boolean;
  updated: string;
  lastKind: MarketMessage["kind"] | null;
  lastMine: boolean | null;
  lastPrice: number | null;
  preview: string | null;
}
export interface MarketMessage {
  id: string;
  mine: boolean;
  kind: "message" | "price" | "withdraw";
  body: string | null;
  price: number | null;
  suggestedPrice: number | null;
  active: boolean;
  sent: string;
}
export interface ConversationView {
  self?: ChatFace;
  focusedHistory?: boolean;
  rooms: MarketConversation[];
  messages: MarketMessage[];
  more: boolean;
}
