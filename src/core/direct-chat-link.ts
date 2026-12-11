const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function directChatHref(peer: string) {
  return "/fantasy/social?" + new URLSearchParams({ view: "chats", peer });
}

/** Public notification landing route. The chat itself requires an eligible signed-in member. */
export function directAlertHref(peer: unknown) {
  return typeof peer === "string" && uuid.test(peer) ? "/notifications?direct=" + peer : null;
}
