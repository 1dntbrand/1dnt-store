import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { siteMetadata } from "@/features/seo/metadata";
import { requestLanguage } from "@/features/storefront/lib/request-language";
import "./globals.css";
import "@/features/storefront/storefront.css";
import "@/features/storefront/motion.css";
import "@/features/storefront/toast.css";
import "@/features/storefront/modal.css";

// Defaults for every page; titles, texts and the share picture live in
// src/config/seo.config.ts.
export const metadata: Metadata = siteMetadata();

export const viewport: Viewport = {
  themeColor: "#f6f5f1",
};

// The document language follows the shopper's language, read per request.
export const instant = false;

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  // In-page links glide (scroll-behavior: smooth in storefront.css); this
  // attribute lets Next.js switch that off while it places a new page, so
  // a route change lands at the top at once instead of gliding elsewhere.
  return (
    <html lang={await requestLanguage()} data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
