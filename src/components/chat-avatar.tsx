import { chatInitials } from "@/core/chat-avatar";
import { MemberAvatar } from "./member-avatar";

export function ChatAvatar({ name, url, official = false, size = 32 }: {
  name: string; url?: string | null; official?: boolean; size?: number;
}) {
  return <MemberAvatar size={size} initials={chatInitials(name)}
    profile={{ displayName: name, avatarUrl: url ?? null, isOfficial: official }} />;
}
