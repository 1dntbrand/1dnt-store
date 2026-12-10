import type { Metadata } from "next";
import Link from "next/link";
import { privatePageMetadata } from "@/features/seo/metadata";
import { fontVariables } from "@/features/storefront/fonts";
import { StatusPage } from "@/features/storefront/components/status-page";
import { requestLanguage } from "@/features/storefront/lib/request-language";
import { statusText } from "@/features/storefront/lib/status-text";
import "./globals.css";

export const metadata: Metadata = privatePageMetadata();

// Rendered per request in the shopper's language (cookie, Accept-Language).
export const instant = false;

/**
 * An address that leads nowhere, anywhere in the app: say so, and lead back
 * to the shop. It replaces the whole document, so it brings its own <html>
 * and styles; "/" takes the shopper to their language.
 */
export default async function GlobalNotFound() {
  const language = await requestLanguage();
  const text = (key: string) => statusText(language, key);
  return (
    <html lang={language} className={fontVariables}>
      <body>
        <StatusPage
          icon="question"
          title={text("notFoundPageTitle")}
          text={text("notFoundPageText")}
          help={text("resultHelp")}
        >
          <Link className="btn result-action" href="/">
            {text("resultBackToShop")}
          </Link>
        </StatusPage>
      </body>
    </html>
  );
}
