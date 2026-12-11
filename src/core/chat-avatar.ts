export type ChatFace = { handle: string; avatarUrl?: string | null };

export const dockedChatProfile = "00000000-0000-4000-8000-000000000001";

export function chatInitials(name: string) {
  const parts = name.trim().replace(/^@/, "").split(/[ _-]+/u).filter(Boolean);
  if (!parts.length) return "?";
  const first = Array.from(parts[0]);
  return (parts.length > 1 ? first[0] + Array.from(parts.at(-1)!)[0] : first.slice(0, 2).join("")).toLocaleUpperCase();
}
