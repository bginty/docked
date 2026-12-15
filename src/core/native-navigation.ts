import { isCustomerSport } from "./customer-sports";
import { legacyAccountLink } from "./legacy-account-link";
import { friendCodePattern, friendPackVersion } from "./referral-rewards";
const id =
  "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
const community = new RegExp(`^/community/(posts)/(${id})$`);
const shortPost = new RegExp(`^/community/(${id})$`);
/** Both the WebView and browser fallback use the user's explicit confirmation POST. */
export function iosVerificationPath(value: string, origin: string): string | null {
  if (origin !== "https://docked.com.au") return null;
  const match = /^https:\/\/docked\.com\.au\/auth\/verify\?(?:type=signup&token_hash=([A-Za-z0-9_-]{20,256})|token_hash=([A-Za-z0-9_-]{20,256})&type=signup)$/.exec(value);
  if (!match || match[0] !== value) return null;
  return "/auth/verify?type=signup&token_hash=" + (match[1] ?? match[2]);
}

// Capacitor keeps the last launch URL even after an email has been confirmed.
// Persist only its digest in this WebView tab, so a reload cannot reopen it.
export async function openIosVerification(
  path: string,
  fromLaunchUrl: boolean,
  currentPath: string,
  storage: Pick<Storage, "getItem" | "setItem">,
) {
  const key = "docked-ios-verification-link";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(path));
  const fingerprint = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  const handled = storage.getItem(key) === fingerprint;
  storage.setItem(key, fingerprint);
  return path !== currentPath && !(fromLaunchUrl && handled);
}
const staticPaths = new Set([
  "/fantasy/play",
  "/fantasy/cards",
  "/fantasy/market",
  "/fantasy/social",
  "/fantasy/profile",
  "/fantasy/packs",
  "/fantasy/results",
  "/fantasy/prizes",
  "/fantasy/history",
  "/app",
  "/app/login",
  "/app/signup",
  "/app/forgot-password",
  "/app/reset-password",
  "/app/onboarding",
  "/app/verify-phone",
  "/app/check-email",
  "/app/verified",
  "/app/password-updated",
  "/app/link-expired",
  "/home",
  "/feed",
  "/following",
  "/community",
  "/notifications",
  "/profile",
  "/dashboard",
  "/compose",
  "/search",
]);
/** Pure allowlist; never imports cookies, session tokens or arbitrary destinations from a deep link. */
export function nativeDeepLink(
  value: string,
  previewOrigin?: string,
): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.username || url.password || url.hash) return null;
  let route: string;
  if (url.protocol === "docked:" && !url.port)
    route = `/${url.hostname}${url.pathname}`;
  else if (
    url.protocol === "https:" &&
    url.origin === previewOrigin &&
    url.hostname !== "docked.com.au" &&
    !url.hostname.endsWith(".docked.com.au") &&
    !/(^|\.)dynastydeck\.com(\.au)?$/.test(url.hostname) &&
    !url.port
  )
    route = url.pathname;
  else return null;
  if (route.endsWith("/") && route !== "/") route = route.slice(0, -1);
  if (url.protocol==="docked:" && route==="/app/signup" && url.search) {
    const q=url.searchParams, keys=[...q.keys()];
    if(keys.length===1 && /^[a-f0-9]{64}$/.test(q.get("invite")??"")) return route+url.search;
    if(keys.length===3 && q.get("campaign")===friendPackVersion && isCustomerSport(q.get("sport")) &&
      (q.get("ref")??"").length<=64 && friendCodePattern.test(q.get("ref")??"")) return route+url.search;
    return null;
  }
  if (url.search) {
    if (!staticPaths.has(route) || !route.startsWith("/fantasy/")) return null;
    const keys = [...url.searchParams.keys()];
    if (
      new Set(keys).size !== keys.length ||
      keys.some((key) => !["sport", "tab", "packs"].includes(key))
    )
      return null;
    const sport = url.searchParams.get("sport");
    if (sport !== null && !isCustomerSport(sport)) return null;
    const tab = url.searchParams.get("tab"),
      packs = url.searchParams.get("packs");
    if (
      tab !== null &&
      !(
        (route === "/fantasy/cards" && tab === "packs") ||
        (route === "/fantasy/packs" && ["buy", "mine", "history"].includes(tab))
      )
    )
      return null;
    if (
      packs !== null &&
      !(
        ((route === "/fantasy/cards" && tab === "packs") ||
          route === "/fantasy/packs") &&
        ["buy", "mine", "history"].includes(packs)
      )
    )
      return null;
    return route + url.search;
  }
  if (community.test(route)) return route;
  const post = route.match(shortPost);
  if (post) return `/community/posts/${post[1]}`;
  if (/^\/profile\/[a-z][a-z0-9_]{2,23}$/.test(route)) return route;
  return staticPaths.has(route) ? route : null;
}
/** Only an authorization code can return; the original WebView's PKCE verifier remains mandatory. */
export function nativeAuthCallback(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (
    url.protocol !== "docked:" ||
    url.hostname !== "auth" ||
    url.pathname !== "/callback" ||
    url.port ||
    url.username ||
    url.password ||
    url.hash
  )
    return null;
  const entries = [...url.searchParams.keys()];
  if (
    entries.some((k) => !["code", "next"].includes(k)) ||
    new Set(entries).size !== entries.length
  )
    return null;
  const code = url.searchParams.get("code"),
    next = url.searchParams.get("next");
  if (
    !code ||
    !/^[A-Za-z0-9_-]{8,512}$/.test(code) ||
    (next !== null &&
      !["/reset-password", "/app/reset-password", "/app/verified"].includes(
        next,
      ))
  )
    return null;
  const query = new URLSearchParams({ code });
  if (next) query.set("next", next);
  return `/auth/callback?${query}`;
}
/** Presentation context only. This mapping never accepts a caller's next URL or credentials. */
export function nativeAppRoute(pathname: string, search = ""): string | null {
  if (pathname === "/join") return legacyAccountLink("join", new URLSearchParams(search));
  const routes: Record<string, string> = {
    "/": "/app",
    "/login": "/app/login",
    "/recover": "/app/forgot-password",
    "/forgot-password": "/app/forgot-password",
    "/reset-password": "/app/reset-password",
  };
  return routes[pathname] ?? null;
}
export function nativeSessionDestination(
  status: number,
  input: unknown,
  pathname: string,
): string | null {
  // Auth/verification screens and the entry gate own their own transitions.
  if (
    nativeAuthenticationScreen(pathname) ||
    status !== 200 ||
    !input ||
    typeof input !== "object"
  )
    return null;
  const session = input as {
    authenticated?: unknown;
    onboardingRequired?: unknown;
    ownerAccess?: unknown;
  };
  if (session.authenticated === false) return "/app/login";
  if (session.authenticated === true && session.ownerAccess === true)
    return /^\/admin(?:\/|$)/.test(pathname) ? null : "/admin/operations";
  if (session.authenticated === true && session.onboardingRequired === true)
    return "/app/onboarding";
  return null;
}
/** These screens own authentication transitions, including consent renewal.
 * A denied gameplay admission is not a reason to interrupt an MFA challenge. */
export function nativeAuthenticationScreen(pathname: string): boolean {
  return (
    pathname === "/app" || pathname.startsWith("/app/") || pathname === "/mfa" ||
    pathname === "/auth/verify" || pathname === "/auth/email-link-status"
  );
}
/** Initial network notifications are not reconnections. Authentication screens
 * own their form state and must not be replaced by a background refresh. */
export function nativeRefreshAllowed(
  pathname: string,
  event: "resume" | "network",
  previouslyOnline?: boolean,
  online?: boolean,
): boolean {
  if (nativeAuthenticationScreen(pathname)) return false;
  return event === "resume" || (previouslyOnline === false && online === true);
}
export function safeSharePath(path: string): string | null {
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  return nativeDeepLink(`docked://${path.slice(1)}`);
}
export const nativePushTypes = [
  "comment",
  "reply",
  "follower",
  "system",
] as const;
export function nativeNotificationRoute(input: unknown): string | null {
  if (!input || typeof input !== "object") return null;
  const value = input as { type?: unknown; path?: unknown };
  if (
    typeof value.type !== "string" ||
    !nativePushTypes.includes(value.type as (typeof nativePushTypes)[number]) ||
    typeof value.path !== "string"
  )
    return null;
  const route = safeSharePath(value.path);
  if (!route) return null;
  const family: Record<(typeof nativePushTypes)[number], RegExp> = {
    comment: /^\/community\/posts\//,
    reply: /^\/community\/posts\//,
    follower: /^\/profile\//,
    system: /^\/(notifications|dashboard|home)$/,
  };
  return family[value.type as (typeof nativePushTypes)[number]].test(route)
    ? route
    : null;
}
