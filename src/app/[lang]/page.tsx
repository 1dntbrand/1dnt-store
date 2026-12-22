import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { seoConfig, siteLanguages } from "@/config/seo.config";
import { JsonLd } from "@/features/seo/json-ld";
import { publicPageMetadata } from "@/features/seo/metadata";
import {
  organizationSchema,
  webPageSchema,
  websiteSchema,
} from "@/features/seo/schema";
import { VisitStatistics } from "@/features/statistics/visit-statistics";
import { Storefront } from "@/features/storefront/storefront";
import type { Language } from "@/features/storefront/lib/catalog";
import { isLanguage } from "@/features/storefront/lib/language";

export async function generateMetadata({
  params,
}: PageProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLanguage(lang)) return {};
  return publicPageMetadata({
    page: "/",
    language: lang,
    ...seoConfig.home[lang],
  });
}

/** The store, in the language of its address. */
export default async function HomePage({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  const page = { page: "/", language: lang, ...seoConfig.home[lang] };
  return (
    <>
      <JsonLd
        graph={[
          organizationSchema(lang),
          websiteSchema(lang),
          webPageSchema(page),
        ]}
      />
      <Storefront
        language={lang}
        titles={
          Object.fromEntries(
            siteLanguages.map((language) => [
              language,
              seoConfig.home[language].title,
            ]),
          ) as Record<Language, string>
        }
      />
      {/* Vercel serves its script only on its own deployments. */}
      {process.env.VERCEL && <VisitStatistics />}
    </>
  );
}
