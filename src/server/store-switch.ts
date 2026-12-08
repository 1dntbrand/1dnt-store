/**
 * The paths that keep working while the store is closed (STORE_OPEN is not
 * "true" in Production). Closing stops new orders and forms; it must not
 * stop what finishes an order already paid: Stripe's webhook, the result
 * page a shopper returns to, the page's own re-check, and the schedule
 * that retries jobs and reconciles payments.
 */
const alwaysOpen = [
  "/api/stripe/webhook",
  "/api/checkout/result",
  "/checkout/result",
] as const;

const alwaysOpenPrefixes = ["/api/tasks/"] as const;

export function staysOpenWhenClosed(pathname: string): boolean {
  return (
    alwaysOpen.some((path) => pathname === path) ||
    alwaysOpenPrefixes.some((prefix) => pathname.startsWith(prefix))
  );
}
