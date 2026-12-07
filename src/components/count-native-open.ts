import { beginsNativeOpen } from "@/core/native-app-opens";

export async function observeNativeOpen(active: boolean) {
  try {
    if (
      navigator.doNotTrack === "1" ||
      (navigator as Navigator & { globalPrivacyControl?: boolean })
        .globalPrivacyControl
    )
      return;
    if (
      !beginsNativeOpen(window.sessionStorage, active, Date.now()) ||
      !navigator.onLine
    )
      return;
    const url = "/api/analytics/native-opens";
    const response = await fetch(url, {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!response.ok || (await response.json()).enabled !== true) return;
    await fetch(url, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ openId: crypto.randomUUID() }),
    });
  } catch {
    /* A missed measurement must never affect the app or its session. */
  }
}
