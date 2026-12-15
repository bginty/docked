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
