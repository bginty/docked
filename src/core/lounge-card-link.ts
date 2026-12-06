import { isCustomerSport, type CustomerSport } from "./customer-sports";
import type { LoungeChannel } from "./locker-room";

export function loungeCardHref(id: string, sport?: CustomerSport, channel?: LoungeChannel, requestId?: string) {
  const query = new URLSearchParams(channel ? { channel } : { rooms: "1" });
  query.set("shareCard", id);
  if (sport) query.set("sport", sport);
  if (requestId) query.set("shareIntent", requestId);
  return "/fantasy/social?" + query;
}

const draftPrefix = "docked:lounge:share-draft:v2:";
const legacyKey = "docked:lounge:share-draft:v1";
const lifetime = 10 * 60 * 1000;
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
export type LoungeCardDraft = {
  member: string; id: string; sport: CustomerSport; requestId: string; expires: number; channel?: LoungeChannel;
};

function draftStores(): Storage[] {
  const stores: Storage[] = [];
  try { stores.push(window.localStorage); } catch { /* Device storage may be disabled. */ }
  try { stores.push(window.sessionStorage); } catch { /* Tab storage may also be disabled. */ }
  return stores;
}

export function canStoreLoungeDraft() {
  const probe = "docked:lounge:storage-check";
  for (const store of draftStores()) {
    try {
      store.setItem(probe, "1");
      store.removeItem(probe);
      return true;
    } catch { /* A private browser can still open an explicit card link. */ }
  }
  return false;
}

function parseDraft(raw: string | null, member: string, requestId: string): LoungeCardDraft | null {
  try {
    const value = JSON.parse(raw ?? "null");
    if (value?.member !== member || !uuid.test(requestId) || typeof value.id !== "string" || !uuid.test(value.id) ||
        !isCustomerSport(value.sport) ||
        !Number.isSafeInteger(value.expires) || value.expires <= Date.now() || value.expires > Date.now() + lifetime) return null;
    return { member, requestId, id: value.id, sport: value.sport, expires: value.expires };
  } catch { return null; }
}

function save(draft: LoungeCardDraft) {
  const { requestId, member, id, sport, expires } = draft;
  for (const store of draftStores()) {
    try {
      store.setItem(draftPrefix + requestId, JSON.stringify({ member, id, sport, expires }));
      return;
    } catch { /* Try tab storage if device storage is unavailable. */ }
  }
}

export function isLoungeDraftStorageKey(key: string | null) {
  return key === null || key.startsWith(draftPrefix);
}

function remove(store: Storage, key: string) {
  store.removeItem(key);
  store.removeItem(key + ":room");
}

export function discardLoungeCard(member: string, requestId: string) {
  if (!uuid.test(requestId)) return;
  const key = draftPrefix + requestId;
  for (const store of draftStores()) {
    try {
      if (JSON.parse(store.getItem(key) ?? "null")?.member === member) remove(store, key);
    } catch { /* Nothing to clear in this store. */ }
  }
}

export function pendingLoungeCard(member: string): LoungeCardDraft | null {
  let latest: LoungeCardDraft | null = null;
  for (const store of draftStores()) {
    try {
      const keys = Array.from({ length: store.length }, (_, index) => store.key(index));
      for (const key of keys) {
        if (!key?.startsWith(draftPrefix)) continue;
        if (key.endsWith(":room")) {
          if (!store.getItem(key.slice(0, -5))) store.removeItem(key);
          continue;
        }
        const draft = parseDraft(store.getItem(key), member, key.slice(draftPrefix.length));
        if (!draft) { remove(store, key); continue; }
        const room = store.getItem(key + ":room");
        if (room === "main" || room === draft.sport) draft.channel = room;
        if (!latest || draft.expires > latest.expires) latest = draft;
      }
    } catch { /* Continue with the other available store. */ }
  }
  try {
    const legacy = window.sessionStorage.getItem(legacyKey);
    if (legacy) {
      window.sessionStorage.removeItem(legacyKey);
      if (!latest) {
        latest = parseDraft(legacy, member, crypto.randomUUID());
        if (latest) save(latest);
      }
    }
  } catch { /* A previous tab may have no accessible draft. */ }
  return latest;
}

export function rememberLoungeCard(member: string, id: string, sport: CustomerSport, requestId: string) {
  const existing = pendingLoungeCard(member);
  if (existing?.requestId === requestId) return;
  if (existing) discardLoungeCard(member, existing.requestId);
  save({ member, id, sport, requestId, expires: Date.now() + lifetime });
}

export function chooseLoungeForDraft(member: string, requestId: string, channel: LoungeChannel) {
  const key = draftPrefix + requestId;
  for (const store of draftStores()) {
    try {
      const saved = parseDraft(store.getItem(key), member, requestId);
      if (saved && (channel === "main" || channel === saved.sport)) store.setItem(key + ":room", channel);
    } catch { /* The explicit room link still works. */ }
  }
}
