import { useCallback, useEffect, useRef, useState } from "react";
import { boundedFetch } from "@/core/bounded-request";
import { isCustomerSport, type CustomerSport } from "@/core/customer-sports";
import type { SportPreferencePatch, SportPreferences } from "@/core/sport-preferences";

const key = (id: string) => "dynasty:sport-changes:" + id;

function readPending(id: string): SportPreferencePatch | undefined {
  try {
    const patch = JSON.parse(localStorage.getItem(key(id)) ?? "null");
    const valid = (v: unknown) => Array.isArray(v) && v.length <= 3 && v.every(isCustomerSport);
    if (patch?.accountId === id &&
      (!patch.favourites || (valid(patch.favourites) &&
        (patch.previousFavourites === null || valid(patch.previousFavourites)))) &&
      (!patch.selected || (isCustomerSport(patch.selected) && valid(patch.recent))) &&
      (patch.favourites || patch.selected)) return patch;
  } catch {}
}

// One queue per signed-in workspace. Navigation, opening the directory and
// reading the current selection never cause a preference write.
function preferenceQueue(
  initial: SportPreferences,
  publish: (value: SportPreferences) => void,
  status: (text: string) => void,
) {
  const id = initial.accountId;
  let saved = initial;
  let pending = readPending(id);
  let busy = false;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout>;
  let generation = 0;

  const current = () => ({ ...saved, ...pending });
  function notify() {
    if (disposed) return;
    publish(current());
    try {
      if (pending) localStorage.setItem(key(id), JSON.stringify(pending));
      else localStorage.removeItem(key(id));
    } catch {}
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(flush, 650);
  }
  async function flush() {
    clearTimeout(timer);
    if (disposed || busy || !pending) return;
    const sent = pending;
    busy = true;
    try {
      const response = await boundedFetch("/api/sport-preferences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sent),
        keepalive: true,
      });
      if (disposed) return;
      const data = await response.json();
      if ((!response.ok && response.status !== 409) || data.sportPreferences?.accountId !== id)
        throw Error();
      saved = data.sportPreferences;
      generation++;
      // Keep changes made during this request. On conflict always show the
      // current server pins and let the member choose again.
      const next: SportPreferencePatch = { accountId: id };
      if (pending.selected && (pending.selected !== sent.selected || response.status === 409)) {
        next.selected = pending.selected;
        next.recent = pending.recent;
      }
      if (response.ok && pending.favourites && pending.favourites !== sent.favourites) {
        next.favourites = pending.favourites;
        next.previousFavourites = saved.favourites;
      }
      pending = next.selected || next.favourites ? next : undefined;
      status(response.ok ? "" : "Your favourites changed. Check them before trying again.");
      notify();
      if (pending) schedule();
    } catch {
      if (!disposed) status("Sports haven’t synced yet. We’ll retry when you reconnect.");
    } finally {
      busy = false;
    }
  }
  function update(change: Partial<SportPreferencePatch>) {
    pending = { accountId: id, ...pending, ...change };
    if (change.favourites) pending.previousFavourites = saved.favourites;
    generation++;
    notify();
    schedule();
  }
  function load(value: SportPreferences, version: number) {
    if (version === generation && !busy) saved = value;
    publish(current());
    if (pending) schedule();
    return current();
  }
  return {
    id, flush, load, update, current,
    version: () => generation,
    dispose() { disposed = true; clearTimeout(timer); },
  };
}

export function useSportPreferences() {
  const queue = useRef<ReturnType<typeof preferenceQueue> | null>(null);
  const [preferences, setPreferences] = useState<SportPreferences | null>(null);
  const [syncNotice, setSyncNotice] = useState("");
  const version = useCallback(() => queue.current?.version() ?? 0, []);
  const restore = useCallback((value: SportPreferences | undefined, at: number) => {
    if (queue.current?.id !== value?.accountId) {
      queue.current?.dispose();
      queue.current = value ? preferenceQueue(value, setPreferences, setSyncNotice) : null;
      setPreferences(null);
      setSyncNotice("");
    }
    return value && queue.current?.load(value, at);
  }, []);
  const pin = useCallback((favourites: CustomerSport[]) => {
    if (queue.current) queue.current.update({ favourites });
    else setPreferences(old => ({ accountId: "", selected: null, recent: [], ...old, favourites }));
  }, []);
  function remember(selected: CustomerSport) {
    const store = queue.current;
    if (!store) return;
    const recent = [selected, ...store.current().recent.filter(id => id !== selected)].slice(0, 3);
    store.update({ selected, recent });
  }
  useEffect(() => {
    const flush = () => { void queue.current?.flush(); };
    const hide = () => { if (document.hidden) flush(); };
    window.addEventListener("pagehide", flush);
    window.addEventListener("online", flush);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("online", flush);
      document.removeEventListener("visibilitychange", hide);
      flush();
      queue.current?.dispose();
      queue.current = null;
    };
  }, []);
  return { preferences, restore, version, pin, remember, syncNotice };
}
