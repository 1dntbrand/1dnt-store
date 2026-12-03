import Stripe from "stripe";
import {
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
    client = new Stripe(key);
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
            display_name: "InPost Paczkomat",
          },
        },
      ],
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
