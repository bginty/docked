import { beginsNativeOpen } from "@/core/native-app-opens";

export function newOpenId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // Older WebViews support secure random bytes before they support randomUUID.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

export async function observeNativeOpen(
  active: boolean,
): Promise<string | null | undefined> {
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
    if (!response.ok) return;
    const permission = await response.json();
    if (permission.enabled !== true) {
      return typeof permission.promptFor === "string"
        ? permission.promptFor
        : null;
    }
    await fetch(url, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ openId: newOpenId() }),
    });
    return null;
  } catch {
    /* A missed measurement must never affect the app or its session. */
  }
}
