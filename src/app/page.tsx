import type { Metadata } from "next";
import { seoConfig } from "@/config/seo.config";
import { JsonLd } from "@/features/seo/json-ld";
import { publicPageMetadata } from "@/features/seo/metadata";
import {
  organizationSchema,
  webPageSchema,
  websiteSchema,
} from "@/features/seo/schema";
import { Storefront } from "@/features/storefront/storefront";
import { requestLanguage } from "@/features/storefront/lib/request-language";

// Rendered per request in the shopper's language (cookie, then
// Accept-Language), so nobody sees English first.
export const instant = false;

export async function generateMetadata(): Promise<Metadata> {
  const language = await requestLanguage();
  return publicPageMetadata({
    path: "/",
    language,
    ...seoConfig.home[language],
  });
}

export default async function HomePage() {
  const language = await requestLanguage();
  const page = { path: "/", language, ...seoConfig.home[language] };
  return (
    <>
      <JsonLd
        graph={[
          organizationSchema(language),
          websiteSchema(language),
          webPageSchema(page),
        ]}
      />
      <Storefront language={language} />
    </>
  );
}
