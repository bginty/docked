"use client";
import { CustomerLightIcon } from "./app-icon";
import { useState } from "react";
import { appearanceCookie, customerAppearance, type CustomerAppearance } from "@/core/customer-appearance";

export function AppearanceSwitch({initial}: {initial: CustomerAppearance}) {
  const [appearance, setAppearance] = useState(() => typeof document === "undefined"
    ? initial : customerAppearance(document.documentElement.dataset.appearance));
  function select(mode: CustomerAppearance) {
    document.documentElement.dataset.appearance = mode;
    document.cookie = appearanceCookie + "=" + mode + "; Path=/; Max-Age=31536000; SameSite=Lax" +
      (location.protocol === "https:" ? "; Secure" : "");
    setAppearance(mode);
  }
  return <section className="app-panel" id="appearance" aria-labelledby="appearance-heading">
    <h2 id="appearance-heading"><CustomerLightIcon name="palette" />Appearance</h2>
    <div className="appearance-options" role="group" aria-label="Colour mode on this device">
      {(["light", "dark"] as const).map(mode =>
        <button key={mode} type="button" aria-pressed={appearance === mode} onClick={() => select(mode)}>
          <CustomerLightIcon name={mode === "light" ? "sun" : "moon"} />{mode === "light" ? "Light" : "Dark"}
        </button>)}
    </div>
  </section>;
}
