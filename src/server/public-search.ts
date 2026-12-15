import { headers } from "next/headers";
import { dynastyDeckPreview } from "../brand/customer-brand";
import { dynastyWebsiteEnabled, primaryWebOrigin as dynastyOrigin } from "@/core/customer-origin";

const primaryEnabled = dynastyWebsiteEnabled(process.env) && process.env.DYNASTY_PRIMARY === "true";
export const publicOrigin =
  dynastyDeckPreview || primaryEnabled || process.env.SITE_URL === dynastyOrigin
    ? dynastyOrigin
    : "https://docked.com.au";

// Production builds also have staging URLs. Only the customer domain is indexed.
export async function publicSearchEnabled() {
  if (
    dynastyDeckPreview ||
    process.env.APP_ENV !== "production" ||
    (!primaryEnabled && process.env.SITE_URL !== publicOrigin)
  )
    return false;
  return (await headers()).get("host")?.toLowerCase() === new URL(publicOrigin).host;
}
