import Stripe from "stripe";
import { variantPhoto } from "@/features/storefront/data/product-photos";
import {
  invoiceNotice,
  pickupNotice,
  setDiscountLabel,
  type OrderSnapshot,
} from "../orders/order-snapshot";
import type { StoredOrder } from "../orders/order-store";
import { resultLink } from "../orders/result-token";
import { requireSetting } from "../setting-error";

// Stripe Checkout (hosted page) for a stored order. Everything sent to
// Stripe is derived from the stored order, so a retry sends the same
// request under the same idempotency key.
// https://docs.stripe.com/api/checkout/sessions/create
// https://docs.stripe.com/api/idempotent_requests

export type CheckoutParams = Stripe.Checkout.SessionCreateParams;
type LineItem = Stripe.Checkout.SessionCreateParams.LineItem;

export type ReturnUrls = { success: string; cancel: string };

/** The set discount, shown on the payment page as one line. */
export type CheckoutDiscount = { amount: number; label: string };

export type BuildCheckoutResult =
  | {
      ok: true;
      // Without `discounts`: the coupon is created at send time.
      params: CheckoutParams;
      discount: CheckoutDiscount | null;
    }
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

/** The Stripe calls checkout makes; tests pass fakes. */
export type SessionCreator = (
  params: CheckoutParams,
  options: { idempotencyKey: string },
) => Promise<{ id: string; url: string | null }>;
export type CouponCreator = (
  params: Stripe.CouponCreateParams,
  options: { idempotencyKey: string },
) => Promise<{ id: string }>;

/** A session lives one hour from order creation (not from the call). */
export const SESSION_TTL_SECONDS = 60 * 60;

/** Stripe refuses an expires_at less than 30 minutes ahead; one more
 * minute covers the time the request takes. */
const MIN_SESSION_SECONDS = 31 * 60;

let client: Stripe | undefined;

/** Server-only Stripe client, created on first use. */
export function getStripe(): Stripe {
  if (!client) {
    // The shopper waits on these calls. The default is 80 s per try; with
    // the SDK's two retries a stuck request would hold checkout for minutes.
    client = new Stripe(requireSetting("STRIPE_SECRET_KEY"), {
      timeout: 20_000,
      maxNetworkRetries: 2,
    });
  }
  return client;
}

const stripeCreate: SessionCreator = (params, options) =>
  getStripe().checkout.sessions.create(params, options);
const stripeCreateCoupon: CouponCreator = (params, options) =>
  getStripe().coupons.create(params, options);

/**
 * Where Stripe fetches product photos from. It loads them itself, so the
 * origin must be public https: PUBLIC_ASSETS_URL (dev.1dnt.eu is behind
 * Vercel's login, localhost is not reachable), else APP_URL (Production).
 * null: no photos, the lines still read fine.
 */
export function assetsOrigin(): string | null {
  const origin = process.env.PUBLIC_ASSETS_URL || process.env.APP_URL;
  return origin?.startsWith("https://") ? origin : null;
}

/** Return links built on the server from APP_URL, never from the request. */
export function returnUrls(order: StoredOrder): ReturnUrls {
  const appUrl = requireSetting("APP_URL");
  return {
    success: resultLink(order, appUrl),
    // The cart stays in the browser; the storefront reopens the checkout.
    cancel: new URL("/?checkout=cancelled", appUrl).toString(),
  };
}

/**
 * Stripe line items as the bag shows them: one line per product at its full
 * price, with its photo, colour and size. The set discount is one separate
 * line (setDiscount), not a lower price on each line.
 */
export function buildLineItems(
  snapshot: OrderSnapshot,
  imageOrigin: string | null = null,
): LineItem[] {
  return snapshot.items.map((item) => {
    const photo = imageOrigin ? variantPhoto(item) : undefined;
    return {
      price_data: {
        currency: "pln",
        unit_amount: item.unitPrice,
        product_data: {
          name: item.title,
          description: item.variant,
          ...(photo && imageOrigin
            ? { images: [new URL(photo, imageOrigin).toString()] }
            : {}),
        },
      },
      quantity: item.qty,
    };
  });
}

/**
 * The set discount of the whole order: full prices minus what each unit
 * really costs (its price group). Exact in grosze, so full lines minus this
 * amount equal the discounted lines.
 */
export function setDiscountAmount(snapshot: OrderSnapshot): number {
  return snapshot.items.reduce(
    (sum, item) =>
      sum +
      item.unitPrice * item.qty -
      item.priceGroups.reduce(
        (paid, group) => paid + group.unitAmount * group.qty,
        0,
      ),
    0,
  );
}

// Stripe's limit for custom_text messages.
const CUSTOM_TEXT_MAX = 1200;
/**
 * What Stripe keeps about the order: its id, and for a company buyer the
 * NIP, so a payment found in the Dashboard or in a payments export shows
 * who needs a VAT invoice.
 */
export function orderMetadata(order: StoredOrder): Record<string, string> {
  const company = order.snapshot.contact.company;
  return {
    orderId: order.orderId,
    ...(company ? { invoiceNip: company.nip } : {}),
  };
}

/** The line above the pay button: the pickup point, then the invoice. */
function submitMessage(snapshot: OrderSnapshot): string {
  return [pickupNotice(snapshot), invoiceNotice(snapshot)]
    .filter((line) => line !== null)
    .join(" ")
    .slice(0, CUSTOM_TEXT_MAX);
}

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
  imageOrigin: string | null = null,
): BuildCheckoutResult {
  const lineItems = buildLineItems(order.snapshot, imageOrigin);
  const goodsAmount = lineItems.reduce(
    (sum, line) =>
      sum + (line.price_data?.unit_amount ?? 0) * (line.quantity ?? 0),
    0,
  );
  const discountAmount = setDiscountAmount(order.snapshot);
  const total = goodsAmount - discountAmount + order.snapshot.shippingAmount;
  if (
    discountAmount < 0 ||
    discountAmount >= goodsAmount ||
    order.amountTotal !== total ||
    total !== order.snapshot.total
  ) {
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
      line_items: lineItems,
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
        submit: { message: submitMessage(order.snapshot) },
      },
      client_reference_id: order.orderId,
      metadata: orderMetadata(order),
      payment_intent_data: { metadata: orderMetadata(order) },
      customer_email: order.snapshot.contact.email,
      // Stripe doesn't have Ukrainian language,
      // "auto" picks language from user's browser settings
      locale:
        order.snapshot.language === "uk" ? "auto" : order.snapshot.language,
      success_url: urls.success,
      cancel_url: urls.cancel,
      expires_at: expiresAt,
    },
    discount:
      discountAmount > 0
        ? { amount: discountAmount, label: setDiscountLabel(order.snapshot) }
        : null,
  };
}

/** The discount line as a one-off Stripe coupon for exactly this order. */
export function couponParams(
  order: StoredOrder,
  discount: CheckoutDiscount,
  expiresAt: number,
): Stripe.CouponCreateParams {
  return {
    amount_off: discount.amount,
    currency: "pln",
    duration: "once",
    // Stripe shows the name as the discount line; 40 characters at most.
    name: discount.label.slice(0, 40),
    max_redemptions: 1,
    // Useless after the session: it cannot be applied to anything else.
    redeem_by: expiresAt + SESSION_TTL_SECONDS,
    metadata: { orderId: order.orderId },
  };
}

/** One coupon per order: a retry gets the same coupon, so the session
 * request stays the same too. */
export function couponIdempotencyKey(order: StoredOrder): string {
  return `checkout-coupon-${order.orderId}`;
}

/** The same order always gets the same key, so a retry cannot open a
 * second session. */
export function checkoutIdempotencyKey(order: StoredOrder): string {
  return `checkout-session-${order.orderId}`;
}

/** Opens a Stripe Checkout Session for a stored order. */
export async function createCheckoutSession(
  order: StoredOrder,
  deps: {
    create?: SessionCreator;
    createCoupon?: CouponCreator;
    urls?: ReturnUrls;
    now?: Date;
    imageOrigin?: string | null;
  } = {},
): Promise<CreateSessionResult> {
  const built = buildCheckoutParams(
    order,
    deps.urls ?? returnUrls(order),
    deps.now,
    deps.imageOrigin === undefined ? assetsOrigin() : deps.imageOrigin,
  );
  if (!built.ok) {
    return { ok: false, code: built.code };
  }

  const create = deps.create ?? stripeCreate;
  const createCoupon = deps.createCoupon ?? stripeCreateCoupon;
  try {
    let params = built.params;
    if (built.discount) {
      const coupon = await createCoupon(
        couponParams(order, built.discount, built.params.expires_at ?? 0),
        { idempotencyKey: couponIdempotencyKey(order) },
      );
      params = { ...params, discounts: [{ coupon: coupon.id }] };
    }
    const session = await create(params, {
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

/** The value if it is one of `values`; undefined for anything else. */
const known = <T extends string>(
  values: readonly T[],
  value: string | null,
): T | undefined => values.find((candidate) => candidate === value);

const sessionState = (
  session: Stripe.Checkout.Session,
): CheckoutSessionState => {
  const status = known(knownStatuses, session.status);
  if (status) return { id: session.id, url: session.url, status };
  // A status this code does not know must not read as "no session": that
  // could open a second payment.
  throw new Error(`Unexpected Checkout Session status: ${session.status}`);
};

/** Stripe does not know the object asked for. */
const isMissing = (error: unknown): boolean =>
  error instanceof Stripe.errors.StripeInvalidRequestError &&
  error.code === "resource_missing";

/** A session by id; null when Stripe does not know it. Other errors
 * reject, so the caller can tell "no session" from "Stripe unreachable". */
async function retrieveSession(
  sessionId: string,
): Promise<Stripe.Checkout.Session | null> {
  try {
    return await getStripe().checkout.sessions.retrieve(sessionId);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/** What checkout needs to know about a session; null when Stripe does not
 * know it, rejects when Stripe cannot be reached. */
export async function retrieveCheckoutSession(
  sessionId: string,
): Promise<CheckoutSessionState | null> {
  const session = await retrieveSession(sessionId);
  return session ? sessionState(session) : null;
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
// Payment confirmation: webhook, reconciliation, result page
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
  const status = known(knownStatuses, session.status);
  const paymentStatus = known(knownPaymentStatuses, session.payment_status);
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
  const session = await retrieveSession(sessionId);
  return session ? toPaymentSession(session) : null;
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
  return getStripe().webhooks.constructEvent(
    rawBody,
    signature,
    requireSetting("STRIPE_WEBHOOK_SECRET"),
  );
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

// ---------------------------------------------------------------------------
// Refunds: the owner refunds in the Stripe Dashboard
// ---------------------------------------------------------------------------

/**
 * The refund events the webhook endpoint subscribes to: charge.refunded
 * when a refund is made (full or partial), refund.updated when one changes
 * status (pending → succeeded, or failed later).
 */
export const refundEventTypes = ["charge.refunded", "refund.updated"] as const;

export function isRefundEventType(
  type: string,
): type is (typeof refundEventTypes)[number] {
  return (refundEventTypes as readonly string[]).includes(type);
}

/**
 * A refund event as the store needs it. It names the payment, not the
 * order: metadata of the Checkout Session is not copied to charges and
 * refunds, so the order is found by its stored PaymentIntent id.
 */
export type RefundEvent = {
  eventId: string;
  eventType: string;
  /** null for a payment made without a PaymentIntent: not ours. */
  paymentIntentId: string | null;
};

/** charge.refunded carries a Charge, refund.updated a Refund; both name
 * their PaymentIntent. */
export function toRefundEvent(event: Stripe.Event): RefundEvent {
  const object = event.data.object as Stripe.Charge | Stripe.Refund;
  const intent = object.payment_intent;
  return {
    eventId: event.id,
    eventType: event.type,
    paymentIntentId: typeof intent === "string" ? intent : (intent?.id ?? null),
  };
}

/**
 * The payment's confirmed refunds now, in grosze: the sum of its refunds
 * with status succeeded. Pending, failed and canceled refunds do not count.
 * Read fresh on every event, so the order the events arrive in does not
 * matter. Rejects when Stripe cannot be reached.
 * https://docs.stripe.com/api/refunds/list
 */
export async function readConfirmedRefunds(
  paymentIntentId: string,
): Promise<number> {
  let total = 0;
  // Auto-pagination: a payment rarely has more than one page of refunds.
  for await (const refund of getStripe().refunds.list({
    payment_intent: paymentIntentId,
    limit: 100,
  })) {
    if (refund.status === "succeeded") total += refund.amount;
  }
  return total;
}
