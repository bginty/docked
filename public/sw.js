/* Dynasty Deck web app v1. Only the public offline shell is cached. Never cache pages,
   API responses, authenticated RSC payloads, cards or member media. */
const CACHE = "docked-public-offline-account-neutral-v4";
const OFFLINE = "/brand/docked/offline.html";
self.addEventListener("install", (event) =>
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add(OFFLINE))),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith("docked-public-offline-") && key !== CACHE,
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("message", (event) => {
  if (event.data?.type === "ACTIVATE_UPDATE") void self.skipWaiting();
});
self.addEventListener("fetch", (event) => {
  if (
    event.request.method !== "GET" ||
    event.request.mode !== "navigate" ||
    new URL(event.request.url).origin !== self.location.origin
  )
    return;
  event.respondWith(
    fetch(event.request).catch(
      async () => (await caches.match(OFFLINE)) || Response.error(),
    ),
  );
});

// Stable sale IDs suppress redelivery after a worker retry. Never cache receipts.
function rememberPush(id) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("docked-push-receipts", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("seen");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result,
        tx = db.transaction("seen", "readwrite"),
        store = tx.objectStore("seen"),
        check = store.get(id);
      let fresh = false;
      check.onsuccess = () => {
        if (!check.result) {
          fresh = true;
          store.put(Date.now(), id);
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve(fresh);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}
self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      const data = event.data?.json();
      if (data?.kind === "lounge-direct") {
        const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
        if (!uuid.test(data.peer) || !uuid.test(data.message)) return;
        const tag = "docked-direct-" + data.message;
        if (!(await rememberPush(tag))) return;
        await self.registration.showNotification("New direct message", {
          body: "Open My chats to read it.", tag, renotify: false,
          data: { href: "/notifications?direct=" + data.peer },
        });
        return;
      }
      if (data?.kind === "market-offer" || data?.kind === "market-chat") {
        const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
        if (!uuid.test(data.id) || !uuid.test(data.room)) return;
        const tag = "docked-offer-" + data.id;
        if (!(await rememberPush(tag))) return;
        await self.registration.showNotification(data.kind === "market-chat" ? "New Dynasty Deck trade message" : "New Dynasty Deck card offer", {
          body: data.kind === "market-chat" ? "Open My chats to read your message." : "Open My chats to review the offer.", tag, renotify: false,
          data: { href: "/app/open-trade?offerRoom=" + data.room + "&focus=" + data.id },
        });
        return;
      }
      if (data?.kind === "lounge") {
        const uuid =
          /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
        if (
          !uuid.test(data.id) ||
          !uuid.test(data.message) ||
          !["main", "nfl", "afl", "nrl"].includes(data.channel)
        )
          return;
        if (!(await rememberPush("lounge-" + data.id))) return;
        const href =
          "/fantasy/social?" +
          new URLSearchParams({ channel: data.category === "community" && !data.giveaway ? "announcements" : data.channel, focus: data.message }) +
          "#message-" +
          data.message;
        const giveaway = data.giveaway === true;
        const company = data.category === "community";
        await self.registration.showNotification(giveaway ? "Dynasty Deck giveaways & offers" : company ? "Dynasty Deck company announcement" : "The Locker Room", {
          body: giveaway ? "Open the Main Lounge to see the latest offer." : company ? "Read the update in Company announcements." : data.category === "mention" ? "You were mentioned in the Lounge." : "You have a Lounge update.",
          tag: "lounge-" + data.id,
          data: { href },
        });
        return;
      }
      if (!data || typeof data.id !== "string" || typeof data.body !== "string")
        return;
      const href = new URL(data.href || "/notifications", self.location.origin);
      if (
        href.origin !== self.location.origin ||
        href.pathname !== "/fantasy/market"
      )
        return;
      if (!(await rememberPush(data.id))) return;
      await self.registration.showNotification("Card sold", {
        body: data.body,
        tag: `docked-sale-${data.id}`,
        renotify: false,
        data: { href: href.href },
      });
    })(),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = event.notification.data?.href || "/notifications";
  event.waitUntil(self.clients.openWindow(href));
});
