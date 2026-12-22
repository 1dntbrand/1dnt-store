"use client";
import { Analytics } from "@vercel/analytics/next";
import { pageAddress } from "./page-address";

/**
 * Counts visits with Vercel Web Analytics: no cookies, nothing saved in the
 * browser. What it collects is described on the customer-care pages about
 * privacy and cookies: change them together.
 */
export function VisitStatistics() {
  return (
    <Analytics
      beforeSend={(event) => ({ ...event, url: pageAddress(event.url) })}
    />
  );
}
