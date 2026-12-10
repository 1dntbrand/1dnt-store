// Every search and sharing setting of the site, in one file: brand, domain,
// page texts, the preview picture, contacts and which addresses search
// engines may show. SEO_GUIDE.md explains each part for a new owner.
//
// This file is also read by scripts/seo-audit.mjs straight from Node, so it
// imports only types and holds plain values.

import type { Language } from "@/features/storefront/lib/catalog";

/** "https://example.com/" or "https://example.com" → "https://example.com". */
function origin(url: string): string {
  return new URL(url).origin;
}

export const seoConfig = {
  brand: {
    name: "ONE IDENTITY",
    shortName: "1DNT",
    slogan: "Your dog. Your style. One identity.",
    /** Served from src/app/icon.png (512×512). */
    logo: "/icon.png",
    foundingYear: "2026",
  },

  /**
   * The public address of the store. Set NEXT_PUBLIC_SITE_URL to change it
   * without touching code; the value below is used when it is not set.
   */
  siteUrl: origin(process.env.NEXT_PUBLIC_SITE_URL || "https://1dnt.eu"),

  /** The language a visitor with no saved choice sees, and llms.txt uses. */
  defaultLanguage: "en",

  /** Open Graph locale of each storefront language. */
  locales: {
    en: "en_GB",
    pl: "pl_PL",
    ru: "ru_RU",
    uk: "uk_UA",
  },

  /** Text of the home page: title up to 60 characters, description 140–160. */
  home: {
    en: {
      title: "BioThane® Dog Collars, Leashes & Harnesses | ONE IDENTITY",
      description:
        "Handmade dog collars, leashes and harnesses of waterproof, vegan BioThane®. Easy to clean and built for every walk. Delivered to InPost points across Poland.",
    },
    pl: {
      title: "Obroże, smycze i szelki dla psa z BioThane® | ONE IDENTITY",
      description:
        "Ręcznie robione obroże, smycze i szelki dla psa z wodoodpornego, wegańskiego BioThane®. Łatwe w czyszczeniu, na każdy spacer. Dostawa do paczkomatów InPost.",
    },
    ru: {
      title: "Ошейники, поводки и шлейки из BioThane® | ONE IDENTITY",
      description:
        "Ошейники, поводки и шлейки для собак ручной работы из водостойкого веганского BioThane®. Легко моются, служат каждый день. Доставка в пункты InPost по Польше.",
    },
    uk: {
      title: "Нашийники, повідці та шлейки з BioThane® | ONE IDENTITY",
      description:
        "Нашийники, повідці та шлейки для собак ручної роботи з водостійкого веганського BioThane®. Легко миються, служать щодня. Доставка до пунктів InPost у Польщі.",
    },
  },

  /**
   * The picture shown when a link to the site is shared: 1200×630 JPEG or
   * PNG in public/. Give a replacement a new file name, so that messengers
   * and social networks do not keep showing the old one from their cache.
   */
  ogImage: {
    path: "/assets/og/one-identity-og.jpg",
    width: 1200,
    height: 630,
    alt: "ONE IDENTITY — Your dog. Your style. One identity. Handmade BioThane® collars, leashes and harnesses.",
  },

  contacts: {
    email: "1dntbrand@gmail.com",
    /** ISO 3166-1 codes of the countries the store delivers to. */
    areaServed: ["PL"],
  },

  /** Profiles of the brand; empty strings are left out everywhere. */
  social: {
    instagram: "https://www.instagram.com/1dnt.eu/",
    facebook: "",
    tiktok: "",
    youtube: "",
  },

  routes: {
    /** Pages search engines may show; they make up sitemap.xml. */
    public: ["/"],
    /** Pages that exist but are kept out of search with noindex. */
    noindex: ["/checkout/result"],
    /**
     * Address prefixes robots.txt closes to crawlers. /coming-soon is the
     * placeholder shown at "/" while the store is closed: it is not
     * noindex (that would hide "/"), only its own address is closed.
     */
    disallow: ["/api/", "/checkout/", "/coming-soon"],
  },
} as const satisfies {
  locales: Record<Language, string>;
  home: Record<Language, { title: string; description: string }>;
  defaultLanguage: Language;
  [key: string]: unknown;
};

/** The full address of a path on the site. */
export function absoluteUrl(path: string): string {
  return new URL(path, seoConfig.siteUrl).href;
}

/** The brand's profile links that are filled in. */
export function socialProfiles(): string[] {
  return Object.values(seoConfig.social).filter((url) => url !== "");
}

/**
 * Whether search engines may index this deployment. Vercel Preview and
 * Development (dev.1dnt.eu) are closed; Production and a local build are
 * open, so `npm run seo:check` sees what the live site serves.
 */
export function isIndexableDeployment(): boolean {
  const environment = process.env.VERCEL_ENV;
  return !environment || environment === "production";
}
