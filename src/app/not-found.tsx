import type { Metadata } from "next";
import Link from "next/link";
import { privatePageMetadata } from "@/features/seo/metadata";
import { StatusPage } from "@/features/storefront/components/status-page";
import { requestLanguage } from "@/features/storefront/lib/request-language";
import { statusText } from "@/features/storefront/lib/status-text";

export const metadata: Metadata = privatePageMetadata();

/** An address that leads nowhere: say so, and lead back to the shop. */
export default async function NotFound() {
  const language = await requestLanguage();
  const text = (key: string) => statusText(language, key);
  return (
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
  );
}
