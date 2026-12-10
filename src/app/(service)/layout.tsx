import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { siteMetadata } from "@/features/seo/metadata";
import { fontVariables } from "@/features/storefront/fonts";
import { requestLanguage } from "@/features/storefront/lib/request-language";
// Every stylesheet of the store, in its cascade layer (see globals.css).
import "../globals.css";

// Pages outside the store's language addresses, such as the payment result
// Stripe returns to. They are never indexed and speak the shopper's
// language, read per request (saved choice, then Accept-Language).
export const metadata: Metadata = siteMetadata();

export const viewport: Viewport = {
  themeColor: "#f6f5f1",
};

export const instant = false;

export default async function ServiceLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <html
      lang={await requestLanguage()}
      className={fontVariables}
      data-scroll-behavior="smooth"
    >
      <body>{children}</body>
    </html>
  );
}
