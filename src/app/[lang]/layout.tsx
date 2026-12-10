import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { siteLanguages } from "@/config/seo.config";
import { siteMetadata } from "@/features/seo/metadata";
import { isLanguage } from "@/features/storefront/lib/language";
import "../globals.css";
import "@/features/storefront/storefront.css";
import "@/features/storefront/motion.css";
import "@/features/storefront/toast.css";
import "@/features/storefront/modal.css";

// The store's pages live under their language: /pl, /en, /ru, /uk. Each
// language is built ahead as a static page; "/" redirects (src/proxy.ts).
export function generateStaticParams() {
  return siteLanguages.map((lang) => ({ lang }));
}

// Defaults for every page; titles, texts and the share picture live in
// src/config/seo.config.ts.
export async function generateMetadata({
  params,
}: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  return siteMetadata(isLanguage(lang) ? lang : undefined);
}

export const viewport: Viewport = {
  themeColor: "#f6f5f1",
};

export default async function LanguageLayout({
  children,
  params,
}: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLanguage(lang)) notFound();
  // In-page links glide (scroll-behavior: smooth in storefront.css); this
  // attribute lets Next.js switch that off while it places a new page, so
  // a route change lands at the top at once instead of gliding elsewhere.
  return (
    <html lang={lang} data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
