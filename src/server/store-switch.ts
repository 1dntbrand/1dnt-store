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
