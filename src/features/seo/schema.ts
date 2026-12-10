// Schema.org nodes for JSON-LD. Each builder returns one plain node; pages
// combine them in <JsonLd graph={[...]} />. Nodes refer to each other by
// "@id", so the store and the website are described once per page.

import {
  absoluteUrl,
  localizedPath,
  seoConfig,
  socialProfiles,
} from "@/config/seo.config";
import { languages, type Language } from "@/features/storefront/lib/catalog";

export type SchemaNode = { "@type": string } & Record<string, unknown>;

const organizationId = absoluteUrl("/#organization");
const websiteId = absoluteUrl("/#website");

/** The store as a business: name, logo, contacts and profiles. */
export function organizationSchema(language: Language): SchemaNode {
  const { brand, contacts, home, ogImage } = seoConfig;
  return {
    "@type": "OnlineStore",
    "@id": organizationId,
    name: brand.name,
    alternateName: brand.shortName,
    slogan: brand.slogan,
    url: absoluteUrl("/"),
    logo: {
      "@type": "ImageObject",
      url: absoluteUrl(brand.logo),
      width: 512,
      height: 512,
    },
    image: absoluteUrl(ogImage.path),
    description: home[language].description,
    foundingDate: brand.foundingYear,
    email: contacts.email,
    telephone: contacts.phone,
    areaServed: [...contacts.areaServed],
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer service",
      email: contacts.email,
      telephone: contacts.phone,
      availableLanguage: [...languages],
    },
    sameAs: socialProfiles(),
  };
}

/** The website itself, published by the store. */
export function websiteSchema(language: Language): SchemaNode {
  return {
    "@type": "WebSite",
    "@id": websiteId,
    url: absoluteUrl("/"),
    name: seoConfig.brand.name,
    alternateName: seoConfig.brand.shortName,
    inLanguage: language,
    publisher: { "@id": organizationId },
  };
}

/** One page of the website, in the language it was rendered in. */
export function webPageSchema({
  page,
  language,
  title,
  description,
}: {
  page: string;
  language: Language;
  title: string;
  description: string;
}): SchemaNode {
  const url = absoluteUrl(localizedPath(language, page));
  return {
    "@type": "WebPage",
    "@id": `${url}#webpage`,
    url,
    name: title,
    description,
    inLanguage: language,
    isPartOf: { "@id": websiteId },
    about: { "@id": organizationId },
    primaryImageOfPage: absoluteUrl(seoConfig.ogImage.path),
  };
}

/** The trail from the home page to the current page, home first. */
export function breadcrumbSchema(
  trail: readonly { name: string; path: string }[],
): SchemaNode {
  return {
    "@type": "BreadcrumbList",
    itemListElement: trail.map((step, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: step.name,
      item: absoluteUrl(step.path),
    })),
  };
}

/** "15000" grosze → "150.00", the decimal form Schema.org expects. */
function amount(minorUnits: number): string {
  return (minorUnits / 100).toFixed(2);
}

/**
 * A product on its own page. Prices come in minor units (grosze), as in
 * src/domain/commerce; several sizes give a price range. Use it only on a
 * page that shows this one product: Google ignores Product markup on lists.
 */
export function productSchema({
  path,
  name,
  description,
  images,
  sku,
  prices,
  inStock,
  currency = "PLN",
}: {
  path: string;
  name: string;
  description: string;
  images: readonly string[];
  sku?: string;
  prices: readonly number[];
  inStock: boolean;
  currency?: string;
}): SchemaNode {
  const url = absoluteUrl(path);
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const offer = {
    url,
    priceCurrency: currency,
    availability: inStock
      ? "https://schema.org/InStock"
      : "https://schema.org/OutOfStock",
    itemCondition: "https://schema.org/NewCondition",
    seller: { "@id": organizationId },
  };
  return {
    "@type": "Product",
    "@id": `${url}#product`,
    name,
    description,
    image: images.map((image) => absoluteUrl(image)),
    ...(sku ? { sku } : {}),
    brand: { "@type": "Brand", name: seoConfig.brand.name },
    offers:
      low === high
        ? { "@type": "Offer", price: amount(low), ...offer }
        : {
            "@type": "AggregateOffer",
            lowPrice: amount(low),
            highPrice: amount(high),
            offerCount: prices.length,
            ...offer,
          },
  };
}
