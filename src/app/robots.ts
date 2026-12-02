import type { MetadataRoute } from "next";
import { publicOrigin, publicSearchEnabled } from "@/server/public-search";

export const dynamic = "force-dynamic";

export default async function robots(): Promise<MetadataRoute.Robots> {
  if (!(await publicSearchEnabled()))
    return { rules: { userAgent: "*", disallow: "/" } };

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/admin/",
        "/api/",
        "/app/",
        "/auth/",
        "/fantasy/",
        "/dashboard/",
        "/mfa/",
      ],
    },
    sitemap: publicOrigin + "/sitemap.xml",
  };
}
