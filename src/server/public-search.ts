import { headers } from "next/headers";

export const publicOrigin = "https://docked.com.au";

// Production builds also have staging URLs. Only the customer domain is indexed.
export async function publicSearchEnabled() {
  if (
    process.env.APP_ENV !== "production" ||
    process.env.SITE_URL !== publicOrigin
  )
    return false;
  return (await headers()).get("host")?.toLowerCase() === "docked.com.au";
}
