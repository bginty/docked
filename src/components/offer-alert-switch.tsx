"use client";
import { Capacitor } from "@capacitor/core";
import { AppIcon } from "./app-icon";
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
  return (
    <section className="market-device-alerts" aria-label="Deal notifications">
      <span className="market-alert-label"><AppIcon name="bell" size={18} /><span>Notifications</span></span>
      <DeviceSwitches />
    </section>
  );
}
