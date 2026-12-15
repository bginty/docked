import { directAlertHref } from "./direct-chat-link";
import { tradeAlertLink } from "./trade-alert-link";
import { isCustomerSport } from "./customer-sports";
import { packShopHref } from "./pack-presentation";

/** Expired cookies should not send a pack shopper back to the collection. */
export function expiredSessionReturnPath(path: string, query: URLSearchParams) {
  if (path === "/app/login") return memberReturnPath(query.get("next"));
  if (path === "/app/open-trade") return memberReturnPath(path + "?" + query);
  if (path === "/fantasy/play" || (path === "/fantasy/cards" && query.get("tab") !== "packs")) {
    const sport = query.get("sport");
    if (isCustomerSport(sport)) return path + "?sport=" + sport;
  }
  if (path === "/fantasy/cards" && query.get("tab") === "packs") {
    const sport = query.get("sport");
    const tab = query.get("packs");
    return packShopHref(
      isCustomerSport(sport) ? sport : undefined,
      tab === "mine" || tab === "history" ? tab : "buy",
    );
  }
  return memberReturnPath(path);
}

/** Presentation/routing only. Identity and MFA must still pass server checks. */
export function memberReturnPath(value?: string | null): string | null {
  if (!value || value.length > 1500 || /[\\\x00-\x20]/.test(value)) return null;
  try {
    if (
      /(?:^|\/)\.\.?(?:\/|$)/.test(decodeURIComponent(value.split(/[?#]/)[0]))
    )
      return null;
    const url = new URL(value, "https://docked.invalid");
    if (
      !value.startsWith("/") ||
      value.startsWith("//") ||
      url.origin !== "https://docked.invalid"
    )
      return null;
    if (url.pathname === "/staff/withdrawal-reviews") {
      const ticket = url.searchParams.get("case");
      return ticket &&
        /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(ticket)
        ? url.pathname + "?case=" + ticket
        : url.pathname;
    }
    if (url.pathname === "/profile/referrals") {
      const sport = url.searchParams.get("sport");
      return sport && ["afl", "nfl", "nrl"].includes(sport) ? url.pathname + "?sport=" + sport : url.pathname;
    }
    if (url.pathname === "/notifications") return directAlertHref(url.searchParams.get("direct"));
    if (url.pathname === "/app/open-trade")
      return tradeAlertLink(url.searchParams.get("offerRoom"), url.searchParams.get("focus"));
    if (
      url.pathname === "/profile/identity-verification" ||
      url.pathname === "/profile/withdrawals"
    )
      return url.pathname;
    if (
      !/^\/(?:fantasy\/(play|cards|market|social|profile|results|prizes|test-wallet)|admin(?:\/(?:incidents|commercial-billing|operations|members|pack-awards|rosters|nfl-history|marketplace|coupons|community(?:\/[a-z-]+)?|workspace\/[a-z-]+))?)\/?$/.test(
        url.pathname,
      )
    )
      return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}
export type MemberAccessFailure =
  "authentication" | "mfa" | "permission" | "service";
export function memberAccessFailure(error: unknown): MemberAccessFailure {
  const message = error instanceof Error ? error.message : "";
  if (message === "Authentication required") return "authentication";
  if (message === "Privileged MFA required") return "mfa";
  if (["Role denied", "Permission denied", "Access denied"].includes(message))
    return "permission";
  return "service";
}
