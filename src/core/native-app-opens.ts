// Keep the foreground state across full page navigations in this WebView.
// A new WebView starts a new sessionStorage namespace.
const stateKey = "docked-native-foreground-v1";
const minimumAwayMs = 30_000;
export function beginsNativeOpen(
  storage: Pick<Storage, "getItem" | "setItem">,
  active: boolean,
  now: number,
) {
  const previous = storage.getItem(stateKey);
  if (!active) {
    if (previous === "active") storage.setItem(stateKey, String(now));
    return false;
  }
  if (previous === "active") return false;
  storage.setItem(stateKey, "active");
  return previous === null || now - Number(previous) >= minimumAwayMs;
}

export function nativeOpenStart(value?: string) {
  if (!value || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)) return null;
  const start = new Date(value);
  return Number.isFinite(start.getTime()) &&
    start.getTime() <= Date.now() &&
    start.toISOString().replace(".000Z", "Z") === value
    ? start
    : null;
}
