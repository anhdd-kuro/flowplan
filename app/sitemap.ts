import type { MetadataRoute } from "next";
import { publicPaths, siteUrl } from "@/modules/publishing/seo";
import { galleryPaths } from "@/modules/templates/public-templates";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return [...publicPaths(), ...(await galleryPaths())].map((path) => ({
    url: `${siteUrl()}${path}`,
    changeFrequency: "weekly",
    priority: path.startsWith("/templates/") ? 0.5 : 0.8,
  }));
}
