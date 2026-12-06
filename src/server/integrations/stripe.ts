import Stripe from "stripe";
import {
  pickupNotice,
  priceGroupDescription,
  type OrderSnapshot,
} from "../orders/order-snapshot";
import type { StoredOrder } from "../orders/order-store";
import { resultLink } from "../orders/result-token";

// Stripe Checkout (hosted page) for a stored order. Everything sent to
// Stripe is derived from the stored order, so a retry sends the same
// request under the same idempotency key.
// https://docs.stripe.com/api/checkout/sessions/create
// https://docs.stripe.com/api/idempotent_requests

export type CheckoutParams = Stripe.Checkout.SessionCreateParams;
type LineItem = Stripe.Checkout.SessionCreateParams.LineItem;

export type ReturnUrls = { success: string; cancel: string };

export type BuildCheckoutResult =
  | { ok: true; params: CheckoutParams }
  // The lines and shipping do not add up to the stored total.
  | { ok: false; code: "amount_mismatch" }
  // Too late to open a session with this order's expires_at.
  | { ok: false; code: "attempt_expired" };

export type CreateSessionResult =
  | { ok: true; sessionId: string; url: string }
  | { ok: false; code: "amount_mismatch" | "attempt_expired" }
  // Network, rate limit or a Stripe outage: the same call can be retried.
  | { ok: false; code: "stripe_unavailable" }
  // Stripe refused the request; retrying the same request will not help.
  | { ok: false; code: "stripe_rejected" };

/** The one Stripe call this module makes; tests pass a fake. */
export type SessionCreator = (
  params: CheckoutParams,
  options: { idempotencyKey: string },
) => Promise<{ id: string; url: string | null }>;

/** A session lives one hour from order creation (not from the call). */
export const SESSION_TTL_SECONDS = 60 * 60;

/** Stripe refuses an expires_at less than 30 minutes ahead; one more
 * minute covers the time the request takes. */
const MIN_SESSION_SECONDS = 31 * 60;

let client: Stripe | undefined;

/** Server-only Stripe client, created on first use. */
export function getStripe(): Stripe {
  if (!client) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
    // The shopper waits on these calls. The default is 80 s per try; with
    // the SDK's two retries a stuck request would hold checkout for minutes.
    client = new Stripe(key, { timeout: 20_000, maxNetworkRetries: 2 });
  }
  return client;
}

const stripeCreate: SessionCreator = (params, options) =>
  getStripe().checkout.sessions.create(params, options);

/** Return links built on the server from APP_URL, never from the request. */
export function returnUrls(order: StoredOrder): ReturnUrls {
  const appUrl = process.env.APP_URL;
  if (!appUrl) throw new Error("APP_URL is not set");
  return {
    success: resultLink(order, appUrl),
    // The cart stays in the browser; the storefront reopens the checkout.
    cancel: new URL("/?checkout=cancelled", appUrl).toString(),
  };
}

/** Stripe line items with the final (discounted) unit prices. */
export function buildLineItems(snapshot: OrderSnapshot): LineItem[] {
  return snapshot.items.flatMap((item) => {
    return item.priceGroups.map((group) => {
      return {
        price_data: {
          currency: "pln",
          unit_amount: group.unitAmount,
          product_data: {
            name: item.title,
            // Colour, size and the set discount, as in the bag.
            description: priceGroupDescription(item, group, snapshot.language),
          },
        },
        quantity: group.qty,
      };
    });
  });
}

// Stripe's limit for custom_text messages.
const CUSTOM_TEXT_MAX = 1200;

/** InPost's own names; orders stored before the point type was kept have
 * none and read as plain "InPost". */
export function shippingName(pointType: string | undefined): string {
  if (pointType?.startsWith("parcel_locker")) return "InPost Paczkomat";
  if (pointType === "pop") return "InPost PaczkoPunkt";
  return "InPost";
}

/** Everything Stripe needs for this order; no network. */
export function buildCheckoutParams(
  order: StoredOrder,
  urls: ReturnUrls,
  now: Date = new Date(),
): BuildCheckoutResult {
  const linesItems = buildLineItems(order.snapshot);
  const goodsAmount = linesItems.reduce(
    (sum, line) =>
      sum + (line.price_data?.unit_amount ?? 0) * (line.quantity ?? 0),
    0,
  );
  const total = goodsAmount + order.snapshot.shippingAmount;
  if (order.amountTotal !== total || total !== order.snapshot.total) {
    return { ok: false, code: "amount_mismatch" };
  }
  const expiresAt =
    Math.floor(order.createdAt.getTime() / 1000) + SESSION_TTL_SECONDS;
  const nowSeconds = Math.floor(now.getTime() / 1000);
  if (expiresAt - nowSeconds < MIN_SESSION_SECONDS) {
    return { ok: false, code: "attempt_expired" };
  }

  return {
    ok: true,
    params: {
      mode: "payment",
      line_items: linesItems,
      shipping_options: [
        {
          shipping_rate_data: {
            type: "fixed_amount",
            fixed_amount: {
              amount: order.snapshot.shippingAmount,
              currency: "pln",
            },
            display_name: shippingName(order.snapshot.pickupPoint.type),
          },
        },
      ],
      custom_text: {
        submit: {
          message: pickupNotice(order.snapshot).slice(0, CUSTOM_TEXT_MAX),
        },
      },
      client_reference_id: order.orderId,
      metadata: { orderId: order.orderId },
      payment_intent_data: { metadata: { orderId: order.orderId } },
      customer_email: order.snapshot.contact.email,
      // Stripe doesn't have Ukrainian language,
      // "auto" picks language from user's browser settings
      locale:
        order.snapshot.language === "uk" ? "auto" : order.snapshot.language,
      success_url: urls.success,
      cancel_url: urls.cancel,
      expires_at: expiresAt,
    },
  };
}

/** The same order always gets the same key, so a retry cannot open a
 * second session. */
export function checkoutIdempotencyKey(order: StoredOrder): string {
  return `checkout-session-${order.orderId}`;
}

/** Opens a Stripe Checkout Session for a stored order. */
export async function createCheckoutSession(
  order: StoredOrder,
  deps: { create?: SessionCreator; urls?: ReturnUrls; now?: Date } = {},
): Promise<CreateSessionResult> {
  const built = buildCheckoutParams(
    order,
    deps.urls ?? returnUrls(order),
    deps.now,
  );
  if (!built.ok) {
    return { ok: false, code: built.code };
  }

  const create = deps.create ?? stripeCreate;
  try {
    const session = await create(built.params, {
      idempotencyKey: checkoutIdempotencyKey(order),
    });
    if (!session.url) {
      return { ok: false, code: "stripe_rejected" };
    }
    return { ok: true, sessionId: session.id, url: session.url };
  } catch (error) {
    console.error("Stripe checkout failed", {
      orderId: order.orderId,
      type: error instanceof Stripe.errors.StripeError ? error.type : "unknown",
    });
    if (
      error instanceof Stripe.errors.StripeConnectionError ||
      error instanceof Stripe.errors.StripeRateLimitError ||
      error instanceof Stripe.errors.StripeAPIError
    ) {
      return { ok: false, code: "stripe_unavailable" };
    }

    return { ok: false, code: "stripe_rejected" };
  }
}

/** What checkout needs to know about an existing session. */
export type CheckoutSessionState = {
  id: string;
  url: string | null;
  status: (typeof knownStatuses)[number];
};

const knownStatuses = ["open", "complete", "expired"] as const;

const sessionState = (
  session: Stripe.Checkout.Session,
): CheckoutSessionState => {
  const status = knownStatuses.find((known) => known === session.status);
  if (status) return { id: session.id, url: session.url, status };
  // A status this code does not know must not read as "no session": that
  // could open a second payment.
  throw new Error(`Unexpected Checkout Session status: ${session.status}`);
};

/** Reads a session by id; null when Stripe does not know it. Other errors
 * reject, so the caller can tell "no session" from "Stripe unreachable". */
export async function retrieveCheckoutSession(
  sessionId: string,
): Promise<CheckoutSessionState | null> {
  try {
    return sessionState(
      await getStripe().checkout.sessions.retrieve(sessionId),
    );
  } catch (error) {
    if (
      error instanceof Stripe.errors.StripeInvalidRequestError &&
      error.code === "resource_missing"
    )
      return null;
    throw error;
  }
}

// Stripe cannot search sessions by metadata, so this lists the sessions
// created while the order could still open one and matches
// client_reference_id. Rejects when Stripe cannot be reached.
async function sessionOfOrder(
  order: StoredOrder,
): Promise<Stripe.Checkout.Session | null> {
  const created = Math.floor(order.createdAt.getTime() / 1000);
  const sessions = getStripe().checkout.sessions.list({
    created: { gte: created - 60, lte: created + SESSION_TTL_SECONDS },
    limit: 100,
  });
  for await (const session of sessions) {
    if (session.client_reference_id === order.orderId) return session;
  }
  return null;
}

/**
 * Finds the session opened for an order whose id was never stored, e.g. the
 * response was lost. Rejects when Stripe cannot be reached.
 */
export async function findCheckoutSession(
  order: StoredOrder,
): Promise<CheckoutSessionState | null> {
  const session = await sessionOfOrder(order);
  return session ? sessionState(session) : null;
}

// ---------------------------------------------------------------------------
// Payment confirmation (exercise 13): webhook, reconciliation, result page
// ---------------------------------------------------------------------------

/** What payment confirmation reads from a session. */
export type PaymentSession = {
  id: string;
  /** client_reference_id, or metadata.orderId; null for a foreign session. */
  orderId: string | null;
  status: (typeof knownStatuses)[number];
  paymentStatus: (typeof knownPaymentStatuses)[number];
  /** In grosze. */
  amountTotal: number | null;
  currency: string | null;
  paymentIntentId: string | null;
};

const knownPaymentStatuses = ["paid", "unpaid", "no_payment_required"] as const;

/** Reads the fields confirmation needs; an unknown status throws, so it is
 * never taken for "not paid". */
export function toPaymentSession(
  session: Stripe.Checkout.Session,
): PaymentSession {
  const status = knownStatuses.find((known) => known === session.status);
  const paymentStatus = knownPaymentStatuses.find(
    (known) => known === session.payment_status,
  );
  if (!status || !paymentStatus) {
    throw new Error(
      `Unexpected Checkout Session state: ${session.status}/${session.payment_status}`,
    );
  }
  const intent = session.payment_intent;
  return {
    id: session.id,
    orderId: session.client_reference_id ?? session.metadata?.orderId ?? null,
    status,
    paymentStatus,
    amountTotal: session.amount_total,
    currency: session.currency,
    paymentIntentId: typeof intent === "string" ? intent : (intent?.id ?? null),
  };
}

/** A session by id for confirmation; null when Stripe does not know it. */
export async function readPaymentSession(
  sessionId: string,
): Promise<PaymentSession | null> {
  try {
    return toPaymentSession(
      await getStripe().checkout.sessions.retrieve(sessionId),
    );
  } catch (error) {
    if (
      error instanceof Stripe.errors.StripeInvalidRequestError &&
      error.code === "resource_missing"
    )
      return null;
    throw error;
  }
}

/** The session of an order whose session id was never stored. */
export async function findPaymentSession(
  order: StoredOrder,
): Promise<PaymentSession | null> {
  const session = await sessionOfOrder(order);
  return session ? toPaymentSession(session) : null;
}

/**
 * Checks Stripe's signature over the exact request body and returns the
 * event. Throws on a wrong signature, a stale timestamp or a missing secret.
 * https://docs.stripe.com/webhooks#verify-official-libraries
 */
export function constructWebhookEvent(
  rawBody: string,
  signature: string,
): Stripe.Event {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET is not set");
  return getStripe().webhooks.constructEvent(rawBody, signature, secret);
}

/**
 * Closes an open session so it can no longer be paid, and returns its final
 * state. Stripe expires only open sessions: one already completed stays
 * complete, and the caller must not treat its order as abandoned.
 * Rejects when Stripe cannot be reached.
 */
export async function expireCheckoutSession(
  sessionId: string,
): Promise<CheckoutSessionState | null> {
  try {
    return sessionState(await getStripe().checkout.sessions.expire(sessionId));
  } catch (error) {
    if (error instanceof Stripe.errors.StripeInvalidRequestError)
      return retrieveCheckoutSession(sessionId);
    throw error;
  }
}
