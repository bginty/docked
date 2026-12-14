import { headers } from "next/headers";
import { dynastyDeckPreview } from "../brand/customer-brand";
import dynastyDomains from "../../config/dynasty-deck-domains.json";

const dynastyOrigin = `https://${dynastyDomains.primary}`;
export const publicOrigin =
  dynastyDeckPreview || process.env.SITE_URL === dynastyOrigin
    ? dynastyOrigin
    : "https://docked.com.au";

// Production builds also have staging URLs. Only the customer domain is indexed.
export async function publicSearchEnabled() {
  if (
    dynastyDeckPreview ||
    process.env.APP_ENV !== "production" ||
    process.env.SITE_URL !== publicOrigin
  )
    return false;
  return (await headers()).get("host")?.toLowerCase() === new URL(publicOrigin).host;
}
