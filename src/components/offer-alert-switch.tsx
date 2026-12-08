"use client";
import { Capacitor } from "@capacitor/core";
import { useEffect, useState } from "react";
import { NativeLoungeAlerts } from "./native-lounge-alerts";
import { WebPushSettings } from "./web-push-settings";

export function OfferAlertSwitch() {
  const [native, setNative] = useState<boolean | null>(null);
  useEffect(() => setNative(Capacitor.isNativePlatform()), []);
  if (native === null) return null;
  return native
    ? <NativeLoungeAlerts hasCategories revision={0} topic="market-offer" />
    : <WebPushSettings lounge offers />;
}
