import { createHash, randomBytes } from "node:crypto";
import { parseCheckoutInput } from "./checkout-input";
import { buildOrderSnapshot } from "./order-snapshot";
import {
  attachStripeSession,
  createOrReadOrder,
  findAttempt,
  getOrderByAttemptId,
  transitionPaymentStatus,
  type AttemptLookup,
  type CreateOrderInput,
  type CreateOrderResult,
  type StoredOrder,
} from "./order-store";
import {
  verifyPickupPoint,
  type PickupVerification,
} from "../integrations/inpost";
import {
  createCheckoutSession,
  expireCheckoutSession,
  findCheckoutSession,
  retrieveCheckoutSession,
  returnUrls,
  type CheckoutSessionState,
  type CreateSessionResult,
} from "../integrations/stripe";
import { variantKey } from "@/domain/commerce/catalog";
import { errorSummary } from "../http/error-summary";

// One checkout attempt, from the browser's request to an open Stripe
// Checkout page. The order is stored before Stripe is called, and every
// repeat of the attempt continues from what is stored, so double clicks,
// network retries and lost responses end in one order and one session.

type ParsedCheckout = Extract<
  ReturnType<typeof parseCheckoutInput>,
  { ok: true }
>["value"];

type InputFailure = Extract<
  ReturnType<typeof parseCheckoutInput>,
  { ok: false }
>;

export type StartCheckoutResult =
  // resultUrl: the signed result page link Stripe returns to. The
  // storefront keeps it to learn the outcome if the shopper never returns.
  | { ok: true; checkoutUrl: string; total: number; resultUrl: string }
  // invalid_input (with the field) or a cart code: out_of_stock, …
  | InputFailure
  // The same attemptId came with a different request.
  | { ok: false; code: "attempt_conflict" }
  // Choose another point / InPost did not answer, try again.
  | { ok: false; code: "pickup_unsupported" | "pickup_unavailable" }
  // Postgres failed; nothing was sent to Stripe after the failure.
  | { ok: false; code: "storage_error" }
  | { ok: false; code: "stripe_unavailable" | "stripe_rejected" }
  | { ok: false; code: "amount_mismatch" }
  // The order is paid or its payment is completing: no second payment.
  // resultUrl is the signed result page link Stripe would return to.
  | { ok: false; code: "already_paid"; resultUrl: string }
  // The attempt can no longer be paid; the shopper starts a new one.
  | { ok: false; code: "attempt_closed" };

/** Everything outside this module that checkout uses; tests pass fakes. */
export type StartCheckoutDeps = {
  findAttempt: (
    attemptId: string,
    requestFingerprint: string,
  ) => Promise<AttemptLookup>;
  saveOrder: (input: CreateOrderInput) => Promise<CreateOrderResult>;
  /** false when the order is no longer pending or has another session. */
  attachSession: (orderId: string, sessionId: string) => Promise<boolean>;
  /** Moves a pending order to expired; false when it has moved on. */
  closeOrder: (orderId: string) => Promise<boolean>;
  verifyPickup: (pointId: string) => Promise<PickupVerification>;
  openSession: (order: StoredOrder, now: Date) => Promise<CreateSessionResult>;
  /** null when Stripe does not know the id; rejects when unreachable. */
  readSession: (sessionId: string) => Promise<CheckoutSessionState | null>;
  /** The session opened for this order, if any; rejects when unreachable. */
  findSession: (order: StoredOrder) => Promise<CheckoutSessionState | null>;
  /** The order of another attempt, read without a fingerprint: it is the
   * attempt this request replaces, so its request differs by design. */
  findReplacedOrder: (attemptId: string) => Promise<StoredOrder | null>;
  /** Closes an open session; returns its final state (an already completed
   * session stays complete). Rejects when Stripe is unreachable. */
  expireSession: (sessionId: string) => Promise<CheckoutSessionState | null>;
  /** The signed result page link of an order. */
  resultUrl: (order: StoredOrder) => string;
  newOrderId: () => string;
  now: () => Date;
};

export const checkoutDeps: StartCheckoutDeps = {
  findAttempt,
  saveOrder: createOrReadOrder,
  attachSession: attachStripeSession,
  closeOrder: (orderId) =>
    transitionPaymentStatus({ orderId, from: "pending", to: "expired" }),
  verifyPickup: (pointId) => verifyPickupPoint(pointId),
  openSession: (order, now) => createCheckoutSession(order, { now }),
  readSession: retrieveCheckoutSession,
  findSession: findCheckoutSession,
  findReplacedOrder: getOrderByAttemptId,
  expireSession: expireCheckoutSession,
  resultUrl: (order) => returnUrls(order).success,
  newOrderId: () => `ord_${randomBytes(8).toString("hex")}`,
  now: () => new Date(),
};

/**
 * A hash of what the shopper asked for. The same request repeated gives the
 * same value; a changed cart, contact or pickup point gives another.
 */
export function requestFingerprint(checkout: ParsedCheckout): string {
  const items = checkout.items
    .map((item) => ({ key: variantKey(item), qty: item.qty }))
    .sort((a, b) => a.key.localeCompare(b.key));

  const data = {
    firstName: checkout.contact.firstName,
    lastName: checkout.contact.lastName,
    email: checkout.contact.email,
    phone: checkout.contact.phone,
    language: checkout.language,
    pickupPointId: checkout.pickupPointId,
    items,
  };

  return createHash("sha256").update(JSON.stringify(data)).digest("hex");
}

/** Takes one checkout attempt as far as an open Stripe Checkout page. */
export async function startCheckout(
  input: unknown,
  deps: StartCheckoutDeps = checkoutDeps,
): Promise<StartCheckoutResult> {
  const parsed = parseCheckoutInput(input);
  if (!parsed.ok) {
    return parsed;
  }
  const checkout = parsed.value;
  const fingerprint = requestFingerprint(checkout);

  let order: StoredOrder;
  let created = false;

  try {
    const lookup = await deps.findAttempt(checkout.attemptId, fingerprint);

    if (lookup.status === "conflict") {
      return { ok: false, code: "attempt_conflict" };
    }

    if (lookup.status === "found") {
      order = lookup.order;
    } else {
      const pickup = await deps.verifyPickup(checkout.pickupPointId);

      if (!pickup.ok) {
        return { ok: false, code: pickup.code };
      }

      const saved = await deps.saveOrder({
        attemptId: checkout.attemptId,
        requestFingerprint: fingerprint,
        snapshot: buildOrderSnapshot({
          checkout,
          pickupPoint: pickup.point,
          orderId: deps.newOrderId(),
          createdAt: deps.now().toISOString(),
        }),
      });

      if (!saved.ok) {
        return { ok: false, code: "attempt_conflict" };
      }

      order = saved.order;
      created = saved.created;
    }
  } catch {
    return { ok: false, code: "storage_error" };
  }

  if (created && checkout.replacesAttemptId) {
    await closeReplacedAttempt(checkout.replacesAttemptId, order, deps);
  }
  return continueToPayment(order, deps);
}

const fromSession = async (
  order: StoredOrder,
  session: CheckoutSessionState | null,
  deps: StartCheckoutDeps,
): Promise<StartCheckoutResult> => {
  if (session?.status === "open") {
    return {
      ok: true,
      checkoutUrl: session.url ?? "",
      total: order.amountTotal,
      resultUrl: deps.resultUrl(order),
    };
  }

  if (session?.status === "complete") {
    return {
      ok: false,
      code: "already_paid",
      resultUrl: deps.resultUrl(order),
    };
  }

  // expired, or Stripe does not know the session
  try {
    await deps.closeOrder(order.orderId);
  } catch {
    return { ok: false, code: "storage_error" };
  }
  return { ok: false, code: "attempt_closed" };
};

/** From a stored order to its open Checkout page, by the order's state. */
async function continueToPayment(
  order: StoredOrder,
  deps: StartCheckoutDeps,
): Promise<StartCheckoutResult> {
  if (
    ["paid", "partially_refunded", "refunded"].includes(order.paymentStatus)
  ) {
    return {
      ok: false,
      code: "already_paid",
      resultUrl: deps.resultUrl(order),
    };
  }
  if (order.paymentStatus !== "pending") {
    return { ok: false, code: "attempt_closed" };
  }

  if (order.stripeSessionId) {
    let session: CheckoutSessionState | null;
    try {
      session = await deps.readSession(order.stripeSessionId);
    } catch {
      return { ok: false, code: "stripe_unavailable" };
    }
    return fromSession(order, session, deps);
  }

  const opened = await deps.openSession(order, deps.now());

  if (!opened.ok) {
    if (opened.code !== "attempt_expired")
      return { ok: false, code: opened.code };
    let found: CheckoutSessionState | null;
    try {
      found = await deps.findSession(order);
    } catch {
      return { ok: false, code: "stripe_unavailable" };
    }
    if (found) {
      let foundAttached: boolean;
      try {
        foundAttached = await deps.attachSession(order.orderId, found.id);
      } catch {
        return { ok: false, code: "storage_error" };
      }
      if (!foundAttached) return { ok: false, code: "attempt_closed" };
      return fromSession(order, found, deps);
    }
    return fromSession(order, null, deps); // closes the order
  }

  let attached: boolean;
  try {
    attached = await deps.attachSession(order.orderId, opened.sessionId);
  } catch {
    return { ok: false, code: "storage_error" };
  }
  if (!attached) return { ok: false, code: "attempt_closed" };

  return {
    ok: true,
    checkoutUrl: opened.url,
    total: order.amountTotal,
    resultUrl: deps.resultUrl(order),
  };
}

/**
 * Closes the unpaid session of the attempt this one replaces, so the
 * shopper cannot pay both the old and the new cart. Best effort: a failure
 * is logged and does not stop the new checkout.
 */
async function closeReplacedAttempt(
  replacesAttemptId: string,
  newOrder: StoredOrder,
  deps: StartCheckoutDeps,
): Promise<void> {
  try {
    const replaced = await deps.findReplacedOrder(replacesAttemptId);
    if (!replaced) return;
    if (replaced.orderId === newOrder.orderId) return;
    if (replaced.paymentStatus !== "pending") return;

    let finalSession: CheckoutSessionState | null = null;

    if (replaced.stripeSessionId) {
      finalSession = await deps.expireSession(replaced.stripeSessionId);
    }

    if (finalSession?.status === "complete") return;

    await deps.closeOrder(replaced.orderId);
  } catch (error) {
    console.error("Replaced attempt not closed", {
      attemptId: replacesAttemptId,
      ...errorSummary(error),
    });
  }
}
