import type { MetadataRoute } from "next";
import { absoluteUrl, seoConfig } from "@/config/seo.config";

/** sitemap.xml: every public page listed in src/config/seo.config.ts. */
export default function sitemap(): MetadataRoute.Sitemap {
  return seoConfig.routes.public.map((path) => ({ url: absoluteUrl(path) }));
}
