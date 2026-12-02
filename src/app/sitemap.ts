import type { MetadataRoute } from "next";
import { publicOrigin, publicSearchEnabled } from "@/server/public-search";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return (await publicSearchEnabled()) ? [{ url: publicOrigin + "/" }] : [];
}
