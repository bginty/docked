"use client";
import { Capacitor } from "@capacitor/core";
import { useEffect, useState } from "react";
import { NativeLoungeAlerts } from "./native-lounge-alerts";
import { WebPushSettings } from "./web-push-settings";

function DeviceSwitches() {
  const [native, setNative] = useState<boolean | null>(null);
  useEffect(() => setNative(Capacitor.isNativePlatform()), []);
  if (native === null) return null;
  return native ? (
    <>
      <NativeLoungeAlerts hasCategories revision={0} topic="market-chat" />
      <NativeLoungeAlerts hasCategories revision={0} topic="market-offer" />
    </>
  ) : (
    <>
      <WebPushSettings lounge chat />
      <WebPushSettings lounge offers />
    </>
  );
}

export function DealAlertSettings() {
  const [open, setOpen] = useState(false);
  return (
    <details className="deal-alerts" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Deal notifications</summary>
      {open && <DeviceSwitches />}
    </details>
  );
}
