import { readConfirmedRefunds, type RefundEvent } from "../integrations/stripe";
import {
  getOrderByPaymentIntentId,
  recordRefund,
  recordUnmatchedRefund,
  type RecordRefundInput,
  type RecordRefundResult,
  type RefundedStatus,
  type RefundTotals,
  type StoredOrder,
} from "./order-store";

// Refunds. The owner refunds in the Stripe Dashboard, fully or in part; Stripe
// sends an event, and the order takes the payment's confirmed refund total
// and the status it means. The event is only a signal: the total is read
// from Stripe each time, so duplicates and events out of order end in the
// same state. The sheet row is rewritten in the same transaction (a job),
// and the owner's own columns there (fulfilment status, tracking) stay.

/** What a confirmed refund total means for an order. */
export type RefundState = RefundTotals;

/**
 * What Stripe's confirmed refund total means for an order: nothing back
 * is "paid" again (a refund that failed is no longer counted), part of the
 * total is a partial refund, the whole total a full one. Stripe never
 * refunds more than was paid; if it ever reported more, the money is back
 * all the same, so that is "refunded" too.
 */
export function refundState(
  amountTotal: number,
  refunded: number,
): RefundState {
  const paymentStatus: RefundedStatus =
    refunded <= 0
      ? "paid"
      : refunded < amountTotal
        ? "partially_refunded"
        : "refunded";
  return { paymentStatus, amountRefunded: refunded };
}

/** Everything a refund touches; tests pass fakes. Each rejects on a
 * failure (Stripe, Postgres): the webhook answers 500 and Stripe retries. */
export type RefundDeps = {
  findOrder: (paymentIntentId: string) => Promise<StoredOrder | null>;
  /** Stripe's total of the payment's succeeded refunds, in grosze. */
  readRefunded: (paymentIntentId: string) => Promise<number>;
  record: (input: RecordRefundInput) => Promise<RecordRefundResult>;
  recordUnmatched: (event: {
    eventId: string;
    eventType: string;
  }) => Promise<void>;
};

export const refundDeps: RefundDeps = {
  findOrder: getOrderByPaymentIntentId,
  readRefunded: readConfirmedRefunds,
  record: recordRefund,
  recordUnmatched: recordUnmatchedRefund,
};

export type SyncRefundResult =
  | RecordRefundResult
  // Recorded in stripe_events with no order, for a person to look at.
  | { ok: false; code: "order_not_found" };

/**
 * One refund event, from the payment to the recorded order. The order is
 * found by its PaymentIntent (a refund event carries no orderId); an event
 * we cannot place is kept in stripe_events for a person, and Stripe is not
 * asked about it. The total comes from Stripe, not from the event, so
 * events in any order and any number of times give the same state.
 *
 * Nothing is caught: if Stripe or Postgres fails, the webhook answers 500
 * and Stripe retries the event for up to three days. Stripe is asked only
 * for an event that can change the order: not for a duplicate, nor for an
 * order that is not paid.
 */
export async function syncRefundEvent(
  event: RefundEvent,
  deps: RefundDeps = refundDeps,
): Promise<SyncRefundResult> {
  const { eventId, eventType, paymentIntentId } = event;
  const order = paymentIntentId ? await deps.findOrder(paymentIntentId) : null;
  if (!paymentIntentId || !order) {
    await deps.recordUnmatched({ eventId, eventType });
    return { ok: false, code: "order_not_found" };
  }

  // Read under the order's lock, not here: two events at once would
  // otherwise race, and the older total could be written last.
  return deps.record({
    eventId,
    eventType,
    orderId: order.orderId,
    readTotals: async () =>
      refundState(order.amountTotal, await deps.readRefunded(paymentIntentId)),
  });
}
