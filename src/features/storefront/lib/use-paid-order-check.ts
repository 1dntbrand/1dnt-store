import { useCallback, useEffect, useState } from "react";
import { clearAttempt, readAttempt } from "./checkout-attempt";
import { clearFormDraft } from "./checkout-form-draft";
import {
  fetchOrderResult,
  forgetOpenOrder,
  readOpenOrders,
} from "./open-orders";
import { settlePaidOrder } from "./paid-cart";
import { readSavedCart } from "./storage";

/** A paid order this visit took out of the bag. */
export type PaidNotice = {
  orderId: string;
  /** Some of its lines left the bag. */
  removed: boolean;
  /** Some of its lines changed since and stayed: the shopper checks them. */
  check: boolean;
};

/**
 * On each visit, asks how the orders this browser sent to payment ended
 * (open-orders.ts): a paid one leaves the bag, as on the result page; an
 * unpaid or unknown one is forgotten; one still being paid is asked about
 * on the next visit. Returns the latest paid order that changed the bag.
 */
export function usePaidOrderCheck(
  changeQuantities: (changes: { id: string; qty: number }[]) => void,
) {
  const [notice, setNotice] = useState<PaidNotice | null>(null);

  useEffect(() => {
    // After the provider's layout effect: the store holds the saved bag.
    const open = readOpenOrders(localStorage, Date.now());
    if (open.length === 0) return;
    let left = false;
    void (async () => {
      for (const link of open) {
        const result = await fetchOrderResult(link);
        if (left) return;
        // Offline, or the payment is still being confirmed: next visit.
        if (!result || result.status === "pending") continue;
        if (result.status !== "paid") {
          forgetOpenOrder(localStorage, link.order);
          continue;
        }
        // This tab's last attempt was the paid order: the next order starts
        // fresh, as after the result page. Otherwise the same purchase again
        // would reuse the paid attempt and land on its result page.
        if (readAttempt(sessionStorage)?.orderId === result.orderId) {
          clearAttempt(sessionStorage);
          clearFormDraft(sessionStorage);
        }
        const cleanup = settlePaidOrder(
          localStorage,
          result,
          readSavedCart(),
          (ids) => changeQuantities(ids.map((id) => ({ id, qty: 0 }))),
        );
        if (cleanup && (cleanup.remove.length > 0 || cleanup.check.length > 0))
          setNotice({
            orderId: result.orderId,
            removed: cleanup.remove.length > 0,
            check: cleanup.check.length > 0,
          });
      }
    })();
    return () => {
      left = true;
    };
  }, [changeQuantities]);

  // Stable, so the notice's timer is not restarted by every render.
  const dismiss = useCallback(() => setNotice(null), []);
  return [notice, dismiss] as const;
}
