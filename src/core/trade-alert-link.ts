const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Build only an internal destination from alert identifiers. The chat read checks membership. */
export function tradeAlertLink(
  room: unknown,
  focus: unknown,
  destination: "entry" | "market" | "chats" = "entry",
) {
  if (typeof room !== "string" || !uuid.test(room)) return null;
  const query = new URLSearchParams({ offerRoom: room });
  if (typeof focus === "string" && uuid.test(focus)) query.set("focus", focus);
  if (destination === "chats") { query.set("view","chats"); return "/fantasy/social?" + query; }
  return (destination === "entry" ? "/app/open-trade?" : "/fantasy/market?") + query;
}
