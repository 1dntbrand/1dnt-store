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

  /**
   * Every page has an address per language: /pl, /en, /ru, /uk. This one is
   * hreflang "x-default", and "/" sends a visitor here when neither a saved
   * choice nor the browser names a language of the store.
   */
  defaultLanguage: "pl",

  /** Open Graph locale of each storefront language. */
  locales: {
    en: "en_GB",
    pl: "pl_PL",
    ru: "ru_RU",
    uk: "uk_UA",
  },

  /**
   * Text of the home page: title up to 60 characters, description 140–160.
   * The title opens with "Dog Gear", what a browser tab shows next to the
   * logo; the words people search for follow it. The brand name reaches
   * search results and share cards as the site name (brand.name).
   */
  home: {
    en: {
      title: "Dog Gear — BioThane® Collars, Leashes & Harnesses | 1DNT",
      description:
        "Handmade dog collars, leashes and harnesses of waterproof, vegan BioThane®. Easy to clean, made in 1–3 working days. Delivered to InPost points across Poland.",
    },
    pl: {
      title: "Dog Gear — obroże, smycze i szelki z BioThane® | 1DNT",
      description:
        "Ręcznie robione obroże, smycze i szelki dla psa z wodoodpornego, wegańskiego BioThane®. Łatwe w czyszczeniu, gotowe w 1–3 dni robocze. Wysyłka InPost.",
    },
    ru: {
      title: "Dog Gear — ошейники, поводки и шлейки из BioThane® | 1DNT",
      description:
        "Ошейники, поводки и шлейки для собак ручной работы из водостойкого веганского BioThane®. Легко моются, готовы за 1–3 рабочих дня. Доставка InPost по Польше.",
    },
    uk: {
      title: "Dog Gear — нашийники, повідці та шлейки з BioThane® | 1DNT",
      description:
        "Нашийники, повідці та шлейки для собак ручної роботи з водостійкого веганського BioThane®. Легко миються, готові за 1–3 робочі дні. Доставка InPost у Польщі.",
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
    phone: "+48 780 030 239",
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
    /**
     * Pages search engines may show, without the language: "/" is served
     * as /pl, /en, /ru and /uk, "/base/collars" as /pl/base/collars and so
     * on. Every language of each page goes into sitemap.xml.
     */
    public: ["/"],
    /** Pages that exist but are kept out of search with noindex. */
    noindex: ["/checkout/result"],
    /**
     * Address patterns robots.txt closes to crawlers ("*" is any text).
     * /pl/coming-soon and the rest are the placeholder a closed store shows
     * at /pl and the other public addresses; they are closed here, not
     * noindex, because noindex would hide /pl itself.
     */
    disallow: ["/api/", "/checkout/", "/*/coming-soon"],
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

/** The languages of the store, in the order of seoConfig.locales. */
export const siteLanguages = Object.keys(seoConfig.locales) as Language[];

/** A page in one language: ("pl", "/") → "/pl", ("pl", "/a") → "/pl/a". */
export function localizedPath(language: Language, page: string): string {
  return page === "/" ? `/${language}` : `/${language}${page}`;
}

/** Every public address of the site: each page in each language. */
export function publicPaths(): string[] {
  return seoConfig.routes.public.flatMap((page) =>
    siteLanguages.map((language) => localizedPath(language, page)),
  );
}

/**
 * hreflang links of a page: every language, plus "x-default" for visitors
 * whose language the store does not speak.
 */
export function languageAlternates(page: string): Record<string, string> {
  return Object.fromEntries([
    ...siteLanguages.map((language) => [
      language,
      absoluteUrl(localizedPath(language, page)),
    ]),
    ["x-default", absoluteUrl(localizedPath(seoConfig.defaultLanguage, page))],
  ]);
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
