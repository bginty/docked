"use client";
import { useEffect, useState } from "react";
import { boundedFetch } from "@/core/bounded-request";
import { Capacitor } from "@capacitor/core";
export function WebPushSettings({
  lounge = false,
  allowEnable = true,
}: { lounge?: boolean; allowEnable?: boolean } = {}) {
  const endpoint = lounge ? "/api/locker-room/push" : "/api/notifications/push";
  const [config, setConfig] = useState<{
      available: boolean;
      publicKey: string | null;
    } | null>(null),
    [message, setMessage] = useState("Checking push availability…"),
    [busy, setBusy] = useState(false),
    [enabled, setEnabled] = useState(false),
    [androidHandoff, setAndroidHandoff] = useState(false),
    [supported, setSupported] = useState(false);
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
      setMessage(
        "Push is not supported in this browser. On iPhone or iPad, add Docked to your Home Screen and open it there. In-app notifications remain available.",
      );
      return;
    }
    void boundedFetch(endpoint)
      .then(async (r) => {
        if (!r.ok) throw Error();
        const c = await r.json();
        if (!active) return;
        setConfig(c);
        setMessage(
          lounge
            ? c.available
              ? "Enable the Lounge categories you selected on this device."
              : "Lounge push delivery is unavailable on this deployment."
            : c.available
              ? "Enable card-sale alerts on this device. Permission is requested only when you choose Enable."
              : "Push delivery is awaiting server configuration. In-app sale notifications are available.",
        );
        if (android) {
          if (c.available)
            setMessage(
              "Set up alerts once in your phone browser. Sign in there with the same Docked account.",
            );
          return;
        }
        const registration = await navigator.serviceWorker.getRegistration();
        const subscription = await registration?.pushManager.getSubscription();
        if (subscription && active) {
          const check = await boundedFetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "status", subscription }),
          });
          if (check.ok) {
            const status = await check.json();
            if (active) setEnabled(status.enabled === true);
          }
        }
      })
      .catch(() => {
        if (active)
          setMessage(
            "Push availability could not be checked. Reload this page to retry.",
          );
      });
    return () => {
      active = false;
    };
  }, [endpoint, lounge]);
  async function update() {
    setBusy(true);
    try {
      // Request permission directly in the tap handler, before other async work.
      if (!enabled) {
        if (!allowEnable || !config?.available || !config.publicKey)
          throw Error(
            "Save your alert preferences before enabling this device.",
          );
        if (Notification.permission === "denied")
          throw Error(
            "Allow notifications for Docked in your browser’s site settings.",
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
          "Docked is preparing offline support. Reload, then try again.",
        );
      let subscription = await registration.pushManager.getSubscription();
      if (enabled) {
        if (subscription) {
          const r = await boundedFetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "disable", subscription }),
          });
          if (!r.ok) throw Error("Could not disable push. Please retry.");
          // Both channels share the origin's subscription. Each server registration is revoked independently.
        }
        setEnabled(false);
        setMessage(
          "Push disabled on this device. In-app notices remain available.",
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
          ? "Lounge push enabled on this device."
          : "Card-sale push enabled on this device.",
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not update push settings.",
      );
    } finally {
      setBusy(false);
    }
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
                "Open Docked in Chrome and choose Lounge → Preferences to enable alerts.",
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
          ? "Lounge alerts show a generic notice. Open Docked to read the message."
          : "Device alerts may show the card and sale amount on your lock screen. Detailed receipts require sign-in."}
      </p>
    </section>
  );
}
