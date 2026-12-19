import type { MetadataRoute } from "next";
import { customerSports } from "@/core/customer-sports";
import { publicOrigin, publicSearchEnabled } from "@/server/public-search";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!(await publicSearchEnabled())) return [];
  return ["/", "/sports", "/how-to-play", ...customerSports.map(s => "/sports/" + s)]
    .map(path => ({ url: publicOrigin + path }));
}
