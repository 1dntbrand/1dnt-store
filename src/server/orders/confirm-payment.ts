import {
  SESSION_TTL_SECONDS,
  findPaymentSession,
  readPaymentSession,
  type PaymentSession,
} from "../integrations/stripe";
import {
  listStalePendingOrders,
  markOrderPaid,
  transitionPaymentStatus,
  type MarkOrderPaidInput,
  type MarkOrderPaidResult,
  type StoredOrder,
} from "./order-store";
import {
  alertPaymentRejected,
  reportsRejection,
  type PaymentRejection,
} from "./payment-alerts";

// Payment confirmation. Stripe tells how a Checkout Session ended (webhook),
// or reconciliation asks it later; both turn the session into one of our
// events and apply it to the stored order. The result page does the same
// when the shopper returns. Applying is idempotent: the same event twice, or the
// webhook and reconciliation for one payment, confirm the order once.

/** The four session events the webhook endpoint subscribes to. */
export const handledEventTypes = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
] as const;
export type HandledEventType = (typeof handledEventTypes)[number];

export function isHandledEventType(type: string): type is HandledEventType {
  return (handledEventTypes as readonly string[]).includes(type);
}

/** Where an event came from: Stripe's own id, or "reconcile:"/"return:"
 * with the session id when we asked Stripe ourselves. */
export type EventMeta = { eventId: string; at: Date };

/** What a session event means for our order. */
export type PaymentEvent =
  | {
      kind: "paid";
      eventId: string;
      eventType: string;
      orderId: string;
      sessionId: string;
      paymentIntentId: string;
      amountTotal: number;
      currency: string;
      paidAt: Date;
    }
  | {
      kind: "failed" | "expired";
      eventId: string;
      eventType: string;
      orderId: string;
      sessionId: string;
    }
  // Nothing to change: payment still in progress (async methods), a session
  // that is not ours, or a paid session without the fields we check.
  | {
      kind: "skip";
      reason: "not_paid_yet" | "not_ours" | "incomplete" | "ignored_type";
    };

export type ApplyResult =
  | {
      ok: true;
      outcome:
        | "paid"
        | "already_paid"
        | "duplicate_event"
        | "failed"
        | "expired"
        // failed/expired for an order that has already moved on.
        | "unchanged"
        | "skipped";
    }
  // Acknowledged to Stripe, but wrong: logged for a person to look at.
  // Retrying the same event would not help.
  | {
      ok: false;
      code:
        | "order_not_found"
        | "session_mismatch"
        | "amount_mismatch"
        | "currency_mismatch"
        | "unexpected_state";
    };

/** The store operations confirmation uses; tests pass fakes. They reject
 * when Postgres fails: the caller answers Stripe 500, and Stripe retries. */
export type ConfirmDeps = {
  markOrderPaid: (input: MarkOrderPaidInput) => Promise<MarkOrderPaidResult>;
  /** pending → failed/expired; false when the order has moved on. */
  closeOrder: (orderId: string, to: "failed" | "expired") => Promise<boolean>;
};

export const confirmDeps: ConfirmDeps = {
  markOrderPaid,
  closeOrder: (orderId, to) =>
    transitionPaymentStatus({ orderId, from: "pending", to }),
};

export type ReconcileDeps = ConfirmDeps & {
  listStalePending: (olderThan: Date) => Promise<StoredOrder[]>;
  /** null when Stripe does not know the id; rejects when unreachable. */
  readSession: (sessionId: string) => Promise<PaymentSession | null>;
  /** The session of an order without a stored id; rejects when unreachable. */
  findSession: (order: StoredOrder) => Promise<PaymentSession | null>;
  now: () => Date;
  /** A payment Stripe reports as made that the store refused; never
   * rejects. Optional: tests leave it out when they do not check it. */
  onRejected?: (orderId: string, code: PaymentRejection) => Promise<void>;
};

export const reconcileDeps: ReconcileDeps = {
  ...confirmDeps,
  listStalePending: (olderThan) => listStalePendingOrders(olderThan),
  readSession: readPaymentSession,
  findSession: findPaymentSession,
  now: () => new Date(),
  onRejected: (orderId, code) =>
    alertPaymentRejected(orderId, code, "reconcile"),
};

export type ReconcileReport = {
  checked: number;
  /** How many orders ended in each outcome or code. */
  outcomes: Record<string, number>;
  /** Orders whose check failed (Stripe or Postgres); tried again next run. */
  failures: number;
};

/** Store totals are in PLN; Stripe reports lower-case ISO codes. */
export const STORE_CURRENCY = "pln";

/** Turns a session event into what it means for our order; no I/O. */
export function paymentEventFromSession(
  eventType: string,
  session: PaymentSession,
  meta: EventMeta,
): PaymentEvent {
  if (!isHandledEventType(eventType)) {
    return { kind: "skip", reason: "ignored_type" };
  }

  if (!session.orderId) {
    return { kind: "skip", reason: "not_ours" };
  }

  const base = {
    eventId: meta.eventId,
    eventType,
    orderId: session.orderId,
    sessionId: session.id,
  };

  if (eventType === "checkout.session.async_payment_failed") {
    return { kind: "failed", ...base };
  }

  if (eventType === "checkout.session.expired") {
    return { kind: "expired", ...base };
  }

  // completed or async_payment_succeeded: money only when Stripe says paid.
  // BLIK or a bank transfer completes Checkout before the money arrives.
  if (session.paymentStatus !== "paid") {
    return { kind: "skip", reason: "not_paid_yet" };
  }

  // Without these there is nothing to check and nothing to refund later.
  if (
    session.amountTotal === null ||
    session.currency === null ||
    session.paymentIntentId === null
  ) {
    return { kind: "skip", reason: "incomplete" };
  }

  return {
    kind: "paid",
    ...base,
    paymentIntentId: session.paymentIntentId,
    amountTotal: session.amountTotal,
    currency: session.currency,
    paidAt: meta.at,
  };
}

/** Applies an event to the stored order. Rejects when Postgres fails. */
export async function applyPaymentEvent(
  event: PaymentEvent,
  deps: ConfirmDeps = confirmDeps,
): Promise<ApplyResult> {
  switch (event.kind) {
    case "skip":
      return { ok: true, outcome: "skipped" };

    case "failed":
    case "expired": {
      // false: the order has moved on (e.g. paid); a late expiry must not
      // undo a payment.
      const closed = await deps.closeOrder(event.orderId, event.kind);
      return { ok: true, outcome: closed ? event.kind : "unchanged" };
    }

    case "paid": {
      if (event.currency !== STORE_CURRENCY) {
        return { ok: false, code: "currency_mismatch" };
      }
      // Listed field by field: a field added to PaymentEvent later must not
      // reach the store unnoticed.
      const result = await deps.markOrderPaid({
        eventId: event.eventId,
        eventType: event.eventType,
        orderId: event.orderId,
        sessionId: event.sessionId,
        paymentIntentId: event.paymentIntentId,
        amountTotal: event.amountTotal,
        paidAt: event.paidAt,
      });
      return result.ok
        ? { ok: true, outcome: result.outcome }
        : { ok: false, code: result.code };
    }
  }
}

/**
 * Finds out how the stale pending orders ended. Each order is checked on its
 * own: one failure is counted and the run goes on.
 */
export async function reconcilePendingOrders(
  deps: ReconcileDeps = reconcileDeps,
): Promise<ReconcileReport> {
  // One moment for the whole run: the boundary and the time of every
  // confirmation come from it.
  const now = deps.now();
  // Orders older than a session's hour: their session has surely ended.
  const boundary = new Date(now.getTime() - SESSION_TTL_SECONDS * 1000);
  const staleList = await deps.listStalePending(boundary);

  const report: ReconcileReport = { checked: 0, outcomes: {}, failures: 0 };
  // One more order ended in this outcome (or code).
  const count = (key: string) => {
    report.outcomes[key] = (report.outcomes[key] ?? 0) + 1;
  };

  for (const order of staleList) {
    report.checked += 1;
    // Each order on its own: one failure is counted, the run goes on.
    try {
      const session = order.stripeSessionId
        ? await deps.readSession(order.stripeSessionId)
        : await deps.findSession(order);

      if (!session) {
        // Stripe never made a session, or forgot it: it cannot be paid.
        const closed = await deps.closeOrder(order.orderId, "expired");
        count(closed ? "expired" : "unchanged");
        continue;
      }

      if (session.status === "open") {
        count("still_open");
        continue;
      }

      // The event the webhook would have sent for this final state.
      const eventType =
        session.status === "complete"
          ? "checkout.session.completed"
          : "checkout.session.expired";
      const meta: EventMeta = { eventId: `reconcile:${session.id}`, at: now };

      const event = paymentEventFromSession(eventType, session, meta);
      const result = await applyPaymentEvent(event, deps);
      count(result.ok ? result.outcome : result.code);
      if (!result.ok && reportsRejection(result.code, "reconcile")) {
        await deps.onRejected?.(order.orderId, result.code);
      }
    } catch {
      report.failures += 1;
      // The order id only: no contacts and no raw errors in the logs.
      console.error("Reconciliation failed for order", {
        orderId: order.orderId,
      });
    }
  }

  return report;
}
