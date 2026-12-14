import {
  isOrderResult,
  type OrderResult,
  type ResultLink,
} from "@/domain/commerce/order-result";

// Orders sent to the payment page whose outcome this browser has not seen
// yet. The shopper may close the tab right after paying, or leave while a
// payment is still being confirmed: the result page, which takes the paid
// lines out of the bag, then never runs. The storefront asks about each
// order on the next visit instead (use-paid-order-check.ts). Only the
// signed result link is kept: it shows the order's state and lines to
// whoever holds it, and nothing else.

export const OPEN_ORDERS_KEY = "one-identity-open-orders";
// One order per checkout; a few cover several tabs or attempts.
const KEEP_ORDERS = 5;

const isLink = (value: unknown): value is ResultLink =>
  typeof value === "object" &&
  value !== null &&
  "order" in value &&
  "expires" in value &&
  "token" in value &&
  typeof value.order === "string" &&
  typeof value.expires === "string" &&
  /^\d{1,12}$/.test(value.expires) &&
  typeof value.token === "string";

/** The query of a result link on this site, or null for any other link. */
export function resultLinkFrom(url: string, origin: string): ResultLink | null {
  try {
    const parsed = new URL(url);
    if (parsed.origin !== origin || parsed.pathname !== "/checkout/result")
      return null;
    const link = {
      order: parsed.searchParams.get("order"),
      expires: parsed.searchParams.get("expires"),
      token: parsed.searchParams.get("token"),
    };
    return isLink(link) && link.order && link.token ? link : null;
  } catch {
    return null;
  }
}

function readAll(storage: Storage): ResultLink[] {
  try {
    const value: unknown = JSON.parse(storage.getItem(OPEN_ORDERS_KEY) ?? "[]");
    return Array.isArray(value) ? value.filter(isLink) : [];
  } catch {
    return [];
  }
}

function writeAll(storage: Storage, links: ResultLink[]): void {
  try {
    if (links.length === 0) storage.removeItem(OPEN_ORDERS_KEY);
    else storage.setItem(OPEN_ORDERS_KEY, JSON.stringify(links));
  } catch {
    // Blocked storage: the result page still clears the bag on return.
  }
}

/** Open orders whose link still works at `now` (ms), oldest first. */
export function readOpenOrders(storage: Storage, now: number): ResultLink[] {
  return readAll(storage).filter((link) => Number(link.expires) * 1000 > now);
}

/** Remembers an order on its way to the payment page. */
export function rememberOpenOrder(storage: Storage, link: ResultLink): void {
  const links = readAll(storage).filter(({ order }) => order !== link.order);
  links.push(link);
  writeAll(storage, links.slice(-KEEP_ORDERS));
}

/** Forgets an order whose outcome this browser has seen. */
export function forgetOpenOrder(storage: Storage, orderId: string): void {
  const links = readAll(storage);
  const rest = links.filter(({ order }) => order !== orderId);
  if (rest.length !== links.length) writeAll(storage, rest);
}

// The server may ask Stripe and wait for the database; past this the
// answer is treated as missing and asked for again later.
const ANSWER_TIMEOUT_MS = 20_000;

/**
 * Asks where an order stands. The server confirms a payment Stripe has
 * finished but not yet reported. null when the answer is not a result
 * (offline, the database down, no answer in time): ask again later.
 */
export async function fetchOrderResult(
  link: ResultLink,
): Promise<OrderResult | null> {
  try {
    const query = new URLSearchParams(link).toString();
    const response = await fetch(`/api/checkout/result?${query}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
    });
    const body: unknown = await response.json().catch(() => null);
    return isOrderResult(body) ? body : null;
  } catch {
    return null;
  }
}
