"use client";
import { productName } from "../brand/customer-brand";
import { useEffect, useRef, useState } from "react";
import { boundedFetch } from "@/core/bounded-request";
import { readPushCapabilities, type PushCapabilities } from "@/core/push-capabilities";
import { Capacitor } from "@capacitor/core";
import { LoungeNotificationSwitch } from "./lounge-notification-switch";
export function WebPushSettings({
  lounge = false,
  offers = false,
  chat = false,
  direct = false,
  allowEnable = true,
  ensureCategories,
  readCapabilities,
}: { lounge?: boolean; offers?: boolean; chat?: boolean; direct?: boolean; allowEnable?: boolean; ensureCategories?: () => Promise<void>; readCapabilities?: () => Promise<PushCapabilities> } = {}) {
  const endpoint = direct ? "/api/locker-room/push?topic=direct-chat" : chat ? "/api/locker-room/push?topic=market-chat" : offers ? "/api/locker-room/push?topic=market-offer" : lounge ? "/api/locker-room/push" : "/api/notifications/push";
  const [config, setConfig] = useState<{
      available: boolean;
      publicKey: string | null;
    } | null>(null),
    [message, setMessage] = useState("Checking push availability…"),
    [busy, setBusy] = useState(false),
    [checking, setChecking] = useState(true),
    [enabled, setEnabled] = useState(false),
    [androidHandoff, setAndroidHandoff] = useState(false),
    [supported, setSupported] = useState(false);
  const changing = useRef(false);
  const sequence = useRef(0);
  useEffect(() => {
    let active = true;
    const android =
      lounge &&
      Capacitor.getPlatform() === "android" &&
      Capacitor.isNativePlatform();
    setAndroidHandoff(android);
    const supported =
      !android &&
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window;
    setSupported(supported);
    if (!supported && !android) {
      setChecking(false);
      setMessage(
        lounge
          ? `For phone alerts, open the ${productName} app or use a browser that supports notifications.`
          : `Push is not supported in this browser. On iPhone or iPad, add ${productName} to your Home Screen and open it there. In-app notifications remain available.`,
      );
      return;
    }
    function check() {
      if (changing.current) return;
      const id = ++sequence.current;
      const current = () => active && id === sequence.current;
      void (readCapabilities ? readCapabilities() : readPushCapabilities(endpoint))
      .then(async (c) => {
        if (!current()) return;
        setConfig(c);
        setMessage(
          lounge
            ? c.available
              ? ""
              : (chat || direct) ? "Message alerts are currently unavailable." : offers ? "Offer alerts are currently unavailable." : "Lounge push delivery is unavailable on this deployment."
            : c.available
              ? "Enable card-sale alerts on this device. Permission is requested only when you choose Enable."
              : "Push delivery is awaiting server configuration. In-app sale notifications are available.",
        );
        if (android) {
          if (c.available)
            setMessage(
              `Set up alerts once in your phone browser. Sign in there with the same ${productName} account.`,
            );
          return;
        }
        const registration = await navigator.serviceWorker.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        if (subscription && current()) {
          const check = await boundedFetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "status", subscription }),
          });
          if (!check.ok) throw Error();
          const status = await check.json();
          if (current()) setEnabled(status.enabled === true && (!lounge || Notification.permission === "granted"));
        } else if (current()) setEnabled(false);
      })
      .catch(() => {
        if (current()) {
          setConfig(null);
          setMessage(
            "Push availability could not be checked. Reload this page to retry.",
          );
        }
      }).finally(() => { if (current()) setChecking(false); });
    }
    check();
    const onVisible = () => { if (!document.hidden) check(); };
    if (lounge) document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [endpoint, lounge, offers, chat, direct, readCapabilities]);
  async function update() {
    if (changing.current) return;
    changing.current = true;
    sequence.current++;
    setBusy(true);
    try {
      // Request permission directly in the tap handler, before other async work.
      const turnOff = enabled && allowEnable;
      if (!turnOff) {
        if ((!allowEnable && !ensureCategories) || !config?.available || !config.publicKey)
          throw Error(
            "Save your alert preferences before enabling this device.",
          );
        if (Notification.permission === "denied")
          throw Error(
            `Allow notifications for ${productName} in your browser’s site settings.`,
          );
        if (
          Notification.permission !== "granted" &&
          (await Notification.requestPermission()) !== "granted"
        )
          throw Error("Permission was not granted.");
      }
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration?.active)
        throw Error(
          `${productName} is preparing offline support. Reload, then try again.`,
        );
      let subscription = await registration.pushManager.getSubscription();
      if (turnOff) {
        if (subscription) {
          const r = await boundedFetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "disable", subscription }),
          });
          if (!r.ok || (lounge && (await r.json()).enabled !== false)) throw Error("Could not disable push. Please retry.");
          // Both channels share the origin's subscription. Each server registration is revoked independently.
        }
        setEnabled(false);
        setMessage(
          lounge ? "" : "Push disabled on this device. In-app notices remain available.",
        );
        return;
      }
      if (!config?.available || !config.publicKey)
        throw Error("Push delivery is not configured yet.");
      if (!subscription) {
        const raw = atob(
          config.publicKey.replaceAll("-", "+").replaceAll("_", "/"),
        );
        const key = Uint8Array.from(raw, (c) => c.charCodeAt(0));
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key,
        });
      }
      await ensureCategories?.();
      const r = await boundedFetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "enable", subscription }),
      });
      const result = await r.json();
      if (!r.ok || !result.enabled)
        throw Error(result.error || "Subscription was not saved. Try again.");
      setEnabled(true);
      setMessage(
        lounge
          ? ""
          : "Card-sale push enabled on this device.",
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not update push settings.",
      );
    } finally {
      changing.current = false;
      setBusy(false);
    }
  }
  if (lounge && !androidHandoff) {
    return <LoungeNotificationSwitch label={direct ? "Direct message alerts on this phone" : chat ? "Message alerts on this phone" : offers ? "Offer alerts on this phone" : undefined} enabled={enabled && allowEnable} busy={checking || busy}
      unavailable={!supported || (!config?.available && !enabled)}
      message={checking ? "" : message} onToggle={() => void update()} />;
  }
  return (
    <section className="app-panel">
      <h2>
        {lounge
          ? "Lounge device notifications"
          : "Card-sale push notifications"}
      </h2>
      <p role="status">{message}</p>
      {androidHandoff && config?.available && allowEnable && (
        <button
          type="button"
          className="button"
          onClick={async () => {
            try {
              const { Browser } = await import("@capacitor/browser");
              await Browser.open({
                url: new URL(
                  "/fantasy/social?settings=alerts",
                  window.location.origin,
                ).href,
              });
            } catch {
              setMessage(
                `Open ${productName} in Chrome and choose Lounge → Preferences to enable alerts.`,
              );
            }
          }}
        >
          Set up phone alerts
        </button>
      )}
      {supported && ((config?.available && allowEnable) || enabled) && (
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => void update()}
        >
          {busy
            ? "Saving…"
            : enabled
              ? "Disable push on this device"
              : "Enable push on this device"}
        </button>
      )}
      <p className="small-note">
        {lounge
          ? `Lounge alerts show a generic notice. Open ${productName} to read the message.`
          : "Device alerts may show the card and sale amount on your lock screen. Detailed receipts require sign-in."}
      </p>
    </section>
  );
}
