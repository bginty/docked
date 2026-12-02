"use client";
import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { boundedFetch } from "@/core/bounded-request";
import { nativeListenerScope } from "@/core/native-listener-scope";

const api = "/api/locker-room/push";
const saved = "docked-lounge-device";
const provider = () => (Capacitor.getPlatform() === "ios" ? "apns" : "fcm");
async function device(action: "enable" | "status" | "disable", token: string) {
  const res = await boundedFetch(api, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action,
      subscription: { provider: provider(), token },
    }),
  });
  if (!res.ok) throw Error("Docked could not update phone alerts. Try again.");
  return (await res.json()).enabled === true;
}
let registering: Promise<string> | undefined;
function register() {
  if (registering) return registering;
  const scope = nativeListenerScope();
  registering = new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(Error("This phone could not register. Try again.")),
      15000,
    );
    const cleanup = () => clearTimeout(timeout);
    void Promise.all([
      scope.track(
        PushNotifications.addListener("registration", (result) => {
          cleanup();
          resolve(result.value);
        }),
      ),
      scope.track(
        PushNotifications.addListener("registrationError", () => {
          cleanup();
          reject(Error("Phone registration failed. Try again."));
        }),
      ),
    ])
      .then(() => PushNotifications.register())
      .catch((e) => {
        cleanup();
        reject(e);
      });
  }).finally(() => {
    scope.close();
    registering = undefined;
  });
  return registering;
}
export async function enableNativeLoungeAlerts() {
  if (!Capacitor.isPluginAvailable("PushNotifications"))
    throw Error("Update Docked to enable phone alerts.");
  const response = await boundedFetch(api);
  if (!response.ok || (await response.json())[provider()] !== true)
    throw Error("Phone alerts are currently unavailable.");
  let { receive } = await PushNotifications.checkPermissions();
  if (receive === "prompt" || receive === "prompt-with-rationale")
    ({ receive } = await PushNotifications.requestPermissions());
  if (receive !== "granted")
    throw Error("Notifications are off on this phone. You can allow Docked notifications in your phone settings.");
  const token = await register();
  if (!(await device("enable", token)))
    throw Error("Notifications could not be enabled on this phone.");
  const previous = localStorage.getItem(saved);
  localStorage.setItem(saved, token);
  if (previous && previous !== token) await device("disable", previous);
}
export async function refreshNativeLoungeDevice() {
  const previous = localStorage.getItem(saved);
  if (
    !previous ||
    !Capacitor.isPluginAvailable("PushNotifications") ||
    !(await device("status", previous))
  )
    return;
  if ((await PushNotifications.checkPermissions()).receive !== "granted") {
    await device("disable", previous);
    localStorage.removeItem(saved);
    return;
  }
  const updated = await register();
  if (previous === updated || !(await device("enable", updated))) return;
  localStorage.setItem(saved, updated);
  await device("disable", previous);
}
export function NativeLoungeAlerts({ allowEnable }: { allowEnable: boolean }) {
  const [enabled, setEnabled] = useState(false),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let current = true;
    async function load() {
      if (!Capacitor.isPluginAvailable("PushNotifications"))
        throw Error("Update Docked to enable phone alerts.");
      const res = await boundedFetch(api);
      if (!res.ok) throw Error("Phone alerts could not be checked.");
      const config = await res.json();
      const cached = localStorage.getItem(saved);
      const active = cached ? await device("status", cached) : false;
      if (current) {
        setReady(config[provider()] === true);
        setEnabled(active);
        setMessage(
          config[provider()] ? "" : "Phone alerts are currently unavailable.",
        );
      }
    }
    void load()
      .catch((e) => {
        if (current) setMessage(e.message);
      })
      .finally(() => {
        if (current) setBusy(false);
      });
    return () => {
      current = false;
    };
  }, []);
  async function toggle() {
    setBusy(true);
    try {
      if (enabled) {
        const token = localStorage.getItem(saved);
        if (!token || (await device("disable", token)))
          throw Error("Please retry disabling alerts.");
        localStorage.removeItem(saved);
        setEnabled(false);
        setMessage("Lounge alerts are off on this device.");
      } else {
        await enableNativeLoungeAlerts();
        setEnabled(true);
        setMessage("Lounge alerts are on for this device.");
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="app-panel">
      <h2>Phone notifications</h2>
      <p role="status">
        {message ||
          (allowEnable
            ? "Receive your selected Lounge alerts on this device."
            : "Select and save the alerts you want to receive.")}
      </p>
      {(enabled || (ready && allowEnable)) && (
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={() => void toggle()}
        >
          {busy
            ? "Saving…"
            : enabled
              ? "Turn off alerts on this device"
              : "Enable alerts on this device"}
        </button>
      )}
    </section>
  );
}
