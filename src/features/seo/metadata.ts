import type { Metadata } from "next";
import {
  absoluteUrl,
  isIndexableDeployment,
  languageAlternates,
  localizedPath,
  seoConfig,
  siteLanguages,
} from "@/config/seo.config";
import type { Language } from "@/features/storefront/lib/catalog";

const closed = { index: false, follow: false } as const;

function shareImage() {
  const { path, width, height, alt } = seoConfig.ogImage;
  return { url: absoluteUrl(path), width, height, alt };
}

/**
 * What every page inherits from the root layout. It has no canonical link,
 * so an error page never claims to be another address.
 */
export function siteMetadata(
  language: Language = seoConfig.defaultLanguage,
): Metadata {
  const { title, description } = seoConfig.home[language];
  return {
    metadataBase: new URL(seoConfig.siteUrl),
    applicationName: seoConfig.brand.name,
    title,
    description,
    // Preview and Development deployments never reach a search index.
    robots: isIndexableDeployment() ? undefined : closed,
    openGraph: {
      type: "website",
      siteName: seoConfig.brand.name,
      title,
      description,
      images: [shareImage()],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [shareImage()],
    },
  };
}

/**
 * A page that search engines should show, in one language: its own title
 * and description, its canonical address, hreflang links to the other
 * languages and the share card. `page` is the address without the
 * language, as in routes.public: "/" for /pl, /en, /ru and /uk.
 */
export function publicPageMetadata({
  page,
  language,
  title,
  description,
}: {
  page: string;
  language: Language;
  title: string;
  description: string;
}): Metadata {
  const path = localizedPath(language, page);
  return {
    title: { absolute: title },
    description,
    alternates: {
      canonical: absoluteUrl(path),
      languages: languageAlternates(page),
    },
    robots: isIndexableDeployment() ? undefined : closed,
    openGraph: {
      type: "website",
      url: absoluteUrl(path),
      siteName: seoConfig.brand.name,
      title,
      description,
      locale: seoConfig.locales[language],
      alternateLocale: siteLanguages
        .filter((other) => other !== language)
        .map((other) => seoConfig.locales[other]),
      images: [shareImage()],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [shareImage()],
    },
  };
}

/** A page that exists for shoppers but never belongs in search results. */
export function privatePageMetadata(title: string = seoConfig.brand.name) {
  return {
    title: { absolute: title },
    robots: closed,
  } satisfies Metadata;
}
