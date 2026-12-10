import type { Metadata } from "next";
import {
  absoluteUrl,
  isIndexableDeployment,
  seoConfig,
} from "@/config/seo.config";
import { languages, type Language } from "@/features/storefront/lib/catalog";

const closed = { index: false, follow: false } as const;

function shareImage() {
  const { path, width, height, alt } = seoConfig.ogImage;
  return { url: absoluteUrl(path), width, height, alt };
}

/**
 * What every page inherits from the root layout. It has no canonical link,
 * so an error page never claims to be another address.
 */
export function siteMetadata(): Metadata {
  const { title, description } = seoConfig.home[seoConfig.defaultLanguage];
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
 * A page that search engines should show: its own title and description,
 * the canonical address and the share card in the visitor's language.
 */
export function publicPageMetadata({
  path,
  language,
  title,
  description,
}: {
  path: string;
  language: Language;
  title: string;
  description: string;
}): Metadata {
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: absoluteUrl(path) },
    robots: isIndexableDeployment() ? undefined : closed,
    openGraph: {
      type: "website",
      url: absoluteUrl(path),
      siteName: seoConfig.brand.name,
      title,
      description,
      locale: seoConfig.locales[language],
      alternateLocale: languages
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
