"use client";
import { Capacitor } from "@capacitor/core";
import { AppIcon } from "./app-icon";
import { useEffect, useState } from "react";
import { NativeLoungeAlerts } from "./native-lounge-alerts";
import { WebPushSettings } from "./web-push-settings";
import { createMarketCapabilitiesReader } from "@/core/push-capabilities";

function DeviceSwitches() {
  const [readCapabilities] = useState(createMarketCapabilitiesReader);
  const [native, setNative] = useState<boolean | null>(null);
  useEffect(() => setNative(Capacitor.isNativePlatform()), []);
  if (native === null) return null;
  return native ? (
    <>
      <NativeLoungeAlerts hasCategories revision={0} topic="market-chat" readCapabilities={readCapabilities} />
      <NativeLoungeAlerts hasCategories revision={0} topic="market-offer" readCapabilities={readCapabilities} />
    </>
  ) : (
    <>
      <WebPushSettings lounge chat readCapabilities={readCapabilities} />
      <WebPushSettings lounge offers readCapabilities={readCapabilities} />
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
