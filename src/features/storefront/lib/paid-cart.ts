import type { CartItem } from "@/domain/commerce/catalog";
import type { ResultLine } from "@/domain/commerce/order-result";
import { forgetOpenOrder } from "./open-orders";

// After a paid order, its lines leave the bag once. The bag lives in
// localStorage and may have changed since the payment started (another tab,
// more of the same product). Only lines that match the paid order exactly
// are removed; a line whose quantity changed stays, and the shopper is asked
// to check the bag. A marker per order makes a reload change nothing again.

/** One paid line from the result page: the variant id and quantity. */
export type PaidLine = ResultLine;

export type CartCleanup = {
  /** Bag lines to remove: same variant, same quantity as paid. */
  remove: string[];
  /** Bag lines of a paid variant whose quantity differs: kept, to check. */
  check: string[];
};

export const CLEARED_ORDERS_KEY = "one-identity-cleared-orders";
// A few recent orders are enough: the marker only has to outlive reloads.
const KEEP_ORDERS = 20;

function readCleared(storage: Storage): string[] {
  try {
    const value: unknown = JSON.parse(
      storage.getItem(CLEARED_ORDERS_KEY) ?? "[]",
    );
    return Array.isArray(value)
      ? value.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

/** Whether this order's lines already left the bag on this device. */
export function isCartCleared(storage: Storage, orderId: string): boolean {
  return readCleared(storage).includes(orderId);
}

/** Remembers that this order's lines left the bag. */
export function markCartCleared(storage: Storage, orderId: string): void {
  const ids = readCleared(storage).filter((id) => id !== orderId);
  ids.push(orderId);
  try {
    storage.setItem(
      CLEARED_ORDERS_KEY,
      JSON.stringify(ids.slice(-KEEP_ORDERS)),
    );
  } catch {
    // Blocked storage: a reload could ask to check the bag once more.
  }
}

/** Which bag lines a paid order takes away, and which to ask about. */
export function paidCartCleanup(
  cart: CartItem[],
  paid: PaidLine[],
): CartCleanup {
  const cleanup: CartCleanup = { remove: [], check: [] };
  for (const line of paid) {
    const inBag = cart.find((item) => item.id === line.id);
    if (!inBag) continue;
    if (inBag.qty === line.qty) cleanup.remove.push(line.id);
    else cleanup.check.push(line.id);
  }
  return cleanup;
}

/**
 * Settles a paid order on this device, once: its lines leave the bag (by
 * `removeLines`, the store's own update) and the order is no longer open.
 * Returns what changed, or null when this device had already settled it.
 */
export function settlePaidOrder(
  storage: Storage,
  order: { orderId: string; lines: PaidLine[] },
  cart: CartItem[],
  removeLines: (ids: string[]) => void,
): CartCleanup | null {
  forgetOpenOrder(storage, order.orderId);
  if (isCartCleared(storage, order.orderId)) return null;
  const cleanup = paidCartCleanup(cart, order.lines);
  if (cleanup.remove.length > 0) removeLines(cleanup.remove);
  markCartCleared(storage, order.orderId);
  return cleanup;
}
