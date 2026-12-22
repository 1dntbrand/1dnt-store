import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import { privatePageMetadata } from "@/features/seo/metadata";
import { VisitStatistics } from "@/features/statistics/visit-statistics";
import { StorefrontProvider } from "@/features/storefront/storefront-context";
import { CheckoutResultView } from "@/features/storefront/components/checkout-result";
import { requestLanguage } from "@/features/storefront/lib/request-language";
import { clientKeyOf } from "@/server/integrations/rate-limit";
import {
  getOrderResult,
  resultDepsFor,
} from "@/server/orders/get-order-result";

// Stripe returns here after payment with a signed link. The
// page reads the order per request and never gets indexed.
export const instant = false;

export const metadata: Metadata = privatePageMetadata();

const one = (value: string | string[] | undefined) =>
  typeof value === "string" ? value : "";

export default async function CheckoutResultPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // Per request, always: the order's state and the link's expiry are read
  // now, never prerendered (the check uses the current time).
  await connection();
  const query = await searchParams;
  const link = {
    order: one(query.order),
    expires: one(query.expires),
    token: one(query.token),
  };
  const clientKey = clientKeyOf(await headers());
  const [result, language] = await Promise.all([
    getOrderResult(link, resultDepsFor(clientKey)),
    requestLanguage(),
  ]);
  return (
    <StorefrontProvider initialLanguage={language}>
      <CheckoutResultView initial={result} link={link} />
      {process.env.VERCEL && <VisitStatistics />}
    </StorefrontProvider>
  );
}
