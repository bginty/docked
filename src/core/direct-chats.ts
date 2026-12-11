import { z } from "zod";
import type { ChatFace } from "./chat-avatar";
import { messageText } from "./locker-room";

export const directMessageInput = z.strictObject({
  peer: z.uuid(), request: z.uuid(), body: messageText.refine(text => text.length > 0),
});
export const usernameSearch = z.string().trim().toLowerCase().regex(/^[a-z0-9_]{1,40}$/);
export type ChatMember = ChatFace & { id: string };
export type DirectSummary = ChatMember & { preview: string; last: string };
export type DirectMessage = { id: string; mine: boolean; body: string; sent: string };
export type DirectThread = { peer: ChatMember; self?: ChatFace; messages: DirectMessage[]; next: string | null; canSend: boolean; agreed: boolean };
export type DirectInbox = { rooms: DirectSummary[]; next: string | null };
