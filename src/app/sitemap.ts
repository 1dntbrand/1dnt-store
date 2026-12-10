import type { MetadataRoute } from "next";
import {
  absoluteUrl,
  languageAlternates,
  localizedPath,
  seoConfig,
  siteLanguages,
} from "@/config/seo.config";

/**
 * sitemap.xml: every public page of src/config/seo.config.ts in every
 * language, each with hreflang links to its other languages.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return seoConfig.routes.public.flatMap((page) =>
    siteLanguages.map((language) => ({
      url: absoluteUrl(localizedPath(language, page)),
      alternates: { languages: languageAlternates(page) },
    })),
  );
}
