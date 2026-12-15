import domains from "../../config/dynasty-deck-domains.json";

export const primaryWebOrigin = "https://" + domains.primary;
const installedAppOrigin = "https://docked.com.au";

export function dynastyWebsiteEnabled(env: Record<string, string | undefined>) {
  return env.DYNASTY_WEB_HOST === domains.primary &&
    env.APP_ENV === "production" &&
    env.DOCKED_HOSTED_PRODUCTION === "true" &&
    env.DOCKED_RELEASE_CHANNEL === "stable" &&
    env.SITE_URL === installedAppOrigin;
}

// siteUrl is validated by the existing deployment and project checks first.
// Never reflect a supplied Host, forwarded header, alias or preview hostname.
export function customerRequestOrigin(
  siteUrl: string,
  host: string | null,
  env: Record<string, string | undefined>,
) {
  return siteUrl === installedAppOrigin && host?.toLowerCase() === domains.primary &&
    dynastyWebsiteEnabled(env) ? primaryWebOrigin : siteUrl;
}

// Only public documents move. Installed shells, existing auth links, cookies,
// push destinations and signed webhooks must keep their original origin.
const publicDocument = /^\/(?:index\.html|how-to-play|sports(?:\/[a-z0-9-]+)?|privacy|terms|commercial-policy|beta-policies|account-deletion|refund-help|refund-policy|retention|rewards(?:\/round-one-2027)?|roster-sources|help|contact|join|login|recover)?\/?$/;

export function legacyWebsiteRedirect(
  { method, headers, url }: Pick<Request, "method" | "headers" | "url">,
  env: Record<string, string | undefined>,
): URL | null {
  if (env.DYNASTY_PRIMARY !== "true" || !dynastyWebsiteEnabled(env)) return null;
  const host = headers.get("host")?.toLowerCase();
  if (host !== "docked.com.au" && host !== "www.docked.com.au") return null;
  if ((method !== "GET" && method !== "HEAD") || headers.has("rsc")) return null;
  const current = new URL(url);
  if (!publicDocument.test(current.pathname)) return null;
  // Keep navigations within an existing old-origin app session on that origin.
  if (current.pathname !== "/" && headers.get("sec-fetch-site") === "same-origin") return null;
  const target = new URL(primaryWebOrigin);
  target.pathname = current.pathname;
  target.search = current.search;
  return target;
}
