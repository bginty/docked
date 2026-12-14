"use client";
import { productName } from "../brand/customer-brand";
import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { boundedFetch } from "@/core/bounded-request";
import { readPushCapabilities, type PushCapabilities } from "@/core/push-capabilities";
import { nativeListenerScope } from "@/core/native-listener-scope";
import { LoungeNotificationSwitch } from "./lounge-notification-switch";

type Topic = "direct-chat" | "lounge" | "market-offer" | "market-chat";
const apiFor = (topic: Topic) => "/api/locker-room/push" + (topic === "lounge" ? "" : "?topic=" + topic);
const savedFor = (topic: Topic) => "docked-" + topic + "-device";
const provider = () => (Capacitor.getPlatform() === "ios" ? "apns" : "fcm");
async function device(action: "enable" | "status" | "disable", token: string, topic: Topic) {
  const res = await boundedFetch(apiFor(topic), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action,
      subscription: { provider: provider(), token },
    }),
  });
  if (!res.ok) throw Error(`${productName} could not update phone alerts. Try again.`);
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
export async function enableNativeLoungeAlerts(ensureCategories?: () => Promise<void>, topic: Topic = "lounge") {
  const saved = savedFor(topic);
  if (!Capacitor.isPluginAvailable("PushNotifications"))
    throw Error(`Update ${productName} to enable phone alerts.`);
  const response = await boundedFetch(apiFor(topic));
  if (!response.ok || (await response.json())[provider()] !== true)
    throw Error("Phone alerts are currently unavailable.");
  let { receive } = await PushNotifications.checkPermissions();
  if (receive === "prompt" || receive === "prompt-with-rationale")
    ({ receive } = await PushNotifications.requestPermissions());
  if (receive !== "granted")
    throw Error(`Notifications are off on this phone. You can allow ${productName} notifications in your phone settings.`);
  const token = await register();
  await ensureCategories?.();
  if (!(await device("enable", token, topic)))
    throw Error("Notifications could not be enabled on this phone.");
  const previous = localStorage.getItem(saved);
  localStorage.setItem(saved, token);
  if (previous && previous !== token) await device("disable", previous, topic);
}
export async function refreshNativeLoungeDevice(topic: Topic = "lounge") {
  const saved = savedFor(topic);
  const previous = localStorage.getItem(saved);
  if (
    !previous ||
    !Capacitor.isPluginAvailable("PushNotifications") ||
    !(await device("status", previous, topic))
  )
    return;
  if ((await PushNotifications.checkPermissions()).receive !== "granted") {
    await device("disable", previous, topic);
    localStorage.removeItem(saved);
    return;
  }
  const updated = await register();
  if (previous === updated || !(await device("enable", updated, topic))) return;
  localStorage.setItem(saved, updated);
  await device("disable", previous, topic);
}
export function NativeLoungeAlerts({ hasCategories, ensureCategories, revision, topic = "lounge", readCapabilities }: {
  hasCategories: boolean;
  ensureCategories?: () => Promise<void>;
  topic?: Topic;
  revision: number;
  readCapabilities?: () => Promise<PushCapabilities>;
}) {
  const saved = savedFor(topic);
  const [enabled, setEnabled] = useState(false),
    [ready, setReady] = useState(false),
    [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  const changing = useRef(false);
  const sequence = useRef(0);
  useEffect(() => {
    let current = true;
    async function load() {
      if (changing.current) return;
      const checkId = ++sequence.current;
      if (!Capacitor.isPluginAvailable("PushNotifications"))
        throw Error(`Update ${productName} to enable phone alerts.`);
      const config = await (readCapabilities ? readCapabilities() : readPushCapabilities(apiFor(topic)));
      const permitted = (await PushNotifications.checkPermissions()).receive === "granted";
      const cached = localStorage.getItem(saved);
      // A chat opt-in can already exist for this phone. Reading its status
      // must never enable alerts or prompt for notification permission.
      const token = cached ?? (topic === "market-chat" && permitted ? await register() : null);
      const active = !!(token && permitted && await device("status", token, topic));
      if (current && checkId === sequence.current) {
        if (active && token && !cached) localStorage.setItem(saved, token);
        setReady(config[provider()] === true);
        setEnabled(active);
        setMessage(
          config[provider()] ? "" : "Phone alerts are currently unavailable.",
        );
      }
    }
    function check() {
      void load()
      .catch((e) => {
        if (current) setMessage(e.message);
      })
      .finally(() => {
        if (current && !changing.current) setBusy(false);
      });
    }
    check();
    const onVisible = () => { if (!document.hidden) check(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      current = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [revision, topic, saved, readCapabilities]);
  async function toggle() {
    if (changing.current) return;
    changing.current = true;
    sequence.current++;
    setBusy(true);
    try {
      if (enabled && hasCategories) {
        const token = localStorage.getItem(saved);
        if (!token || (await device("disable", token, topic)))
          throw Error("Please retry disabling alerts.");
        localStorage.removeItem(saved);
        setEnabled(false);
        setMessage("");
      } else {
        await enableNativeLoungeAlerts(ensureCategories, topic);
        setEnabled(true);
        setMessage("");
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Please try again.");
    } finally {
      changing.current = false;
      setBusy(false);
    }
  }
  return (
    <LoungeNotificationSwitch label={topic === "direct-chat" ? "Direct message alerts on this phone" : topic === "market-chat" ? "Message alerts on this phone" : topic === "market-offer" ? "Offer alerts on this phone" : undefined} enabled={enabled && hasCategories} busy={busy} unavailable={!ready && !enabled}
      message={message} onToggle={() => void toggle()} />
  );
}
