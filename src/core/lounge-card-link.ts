import { isCustomerSport, type CustomerSport } from "./customer-sports";
import type { LoungeChannel } from "./locker-room";

/** Only the copy ID is submitted for posting. The server resolves the owner's card. */
export function loungeCardHref(id: string, sport?: CustomerSport, channel?: LoungeChannel) {
  const query = new URLSearchParams(channel ? { channel } : { rooms: "1" });
  query.set("shareCard", id);
  if (sport) query.set("sport", sport);
  return "/fantasy/social?" + query;
}

const draftKey = "docked:lounge:share-draft:v1";
const draftLifetime = 10 * 60 * 1000;
export type LoungeCardDraft = { id: string; member: string; sport: CustomerSport; expires: number };

/** Tab-local navigation intent only. Sending always rechecks current ownership on the server. */
export function rememberLoungeCard(member: string, id: string, sport: CustomerSport) {
  try {
    sessionStorage.setItem(draftKey, JSON.stringify({ member, id, sport, expires: Date.now() + draftLifetime }));
  } catch { /* Sharing still works when tab storage is disabled. */ }
}

export function discardLoungeCard(id: string) {
  try {
    if (JSON.parse(sessionStorage.getItem(draftKey) ?? "null")?.id === id) sessionStorage.removeItem(draftKey);
  } catch { /* No stored draft is needed to post. */ }
}

export function pendingLoungeCard(member: string): LoungeCardDraft | null {
  try {
    const draft = JSON.parse(sessionStorage.getItem(draftKey) ?? "null");
    if (draft?.member === member && typeof draft.id === "string" &&
        /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(draft.id) &&
        isCustomerSport(draft.sport) && Number.isSafeInteger(draft.expires) &&
        draft.expires > Date.now() && draft.expires <= Date.now() + draftLifetime) return draft;
    sessionStorage.removeItem(draftKey);
  } catch { /* No resumable intent. */ }
  return null;
}
