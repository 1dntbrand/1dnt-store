import { publicPaths } from "@/config/seo.config";
import { isLanguage } from "@/features/storefront/lib/language";

/**
 * The paths that keep working while the store is closed (STORE_OPEN is not
 * "true" in Production). Closing stops new orders and forms; it must not
 * stop what finishes an order already paid: Stripe's webhook, the result
 * page a shopper returns to, the page's own re-check, the schedule that
 * retries jobs and reconciles payments, and the bot's own chat (its
 * webhook moves to 1dnt.eu before the store opens).
 */
const alwaysOpen = [
  "/api/stripe/webhook",
  "/api/checkout/result",
  "/checkout/result",
  "/api/telegram/webhook",
  "/api/orders/sheet",
] as const;

const alwaysOpenPrefixes = ["/api/tasks/"] as const;

export function staysOpenWhenClosed(pathname: string): boolean {
  return (
    alwaysOpen.some((path) => pathname === path) ||
    alwaysOpenPrefixes.some((prefix) => pathname.startsWith(prefix))
  );
}

/**
 * What a closed store answers at this path: the paid-order paths stay open,
 * the API refuses, a public page shows the coming-soon placeholder, and any
 * other address is a real 404, so neither a made-up address nor a page
 * missing from routes.public answers 200 or shows the store.
 */
export function whenClosed(
  pathname: string,
): "open" | "closed-api" | "placeholder" | "not-found" {
  if (staysOpenWhenClosed(pathname)) return "open";
  if (pathname === "/api" || pathname.startsWith("/api/")) return "closed-api";
  const page = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return publicPaths().includes(page) ? "placeholder" : "not-found";
}

/** Top-level folders of the app that are not a language. */
const nonLanguageRoots = ["api", "checkout", "_next", "_vercel"];

/**
 * An address no page can answer: its first segment is neither a language
 * nor one of the app's other folders. "/de" would otherwise reach the
 * store's layout as language "de"; it goes straight to the 404 page.
 */
export function leadsNowhere(pathname: string): boolean {
  const first = pathname.split("/")[1];
  return (
    first !== "" && !isLanguage(first) && !nonLanguageRoots.includes(first)
  );
}

/** A rewrite target no route matches, so Next.js renders its 404 page. */
export const notFoundPath = "/404/not-found";
