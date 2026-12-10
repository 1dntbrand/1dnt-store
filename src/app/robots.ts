import type { MetadataRoute } from "next";
import {
  absoluteUrl,
  isIndexableDeployment,
  seoConfig,
} from "@/config/seo.config";

/** robots.txt, built at deploy time from src/config/seo.config.ts. */
export default function robots(): MetadataRoute.Robots {
  // Preview and Development deployments stay out of every index.
  if (!isIndexableDeployment())
    return { rules: { userAgent: "*", disallow: "/" } };

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [...seoConfig.routes.disallow],
    },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
