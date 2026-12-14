import { after } from "next/server";
import type Stripe from "stripe";
import {
  constructWebhookEvent,
  isRefundEventType,
  toPaymentSession,
  toRefundEvent,
} from "@/server/integrations/stripe";
import {
  applyPaymentEvent,
  isHandledEventType,
  paymentEventFromSession,
} from "@/server/orders/confirm-payment";
import { deliverOrderJobsSafely } from "@/server/orders/deliver-notifications";
import { alertPaymentRejected } from "@/server/orders/payment-alerts";
import { syncRefundEvent } from "@/server/orders/sync-refunds";

const json = (status: number, body: object) => Response.json(body, { status });

const received = () => json(200, { received: true });

export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");

  if (!signature) return json(400, { ok: false });
  const body = await request.text();

  let event: Stripe.Event;
  try {
    event = constructWebhookEvent(body, signature);
  } catch {
    return json(400, { ok: false });
  }

  if (isRefundEventType(event.type)) return handleRefundEvent(event);
  if (isHandledEventType(event.type)) return handleSessionEvent(event);
  return received();
}

/**
 * A refund the owner made in the Dashboard. The endpoint must subscribe to
 * charge.refunded and refund.updated.
 */
async function handleRefundEvent(event: Stripe.Event): Promise<Response> {
  try {
    const result = await syncRefundEvent(toRefundEvent(event));
    if (result.ok && result.outcome === "updated") {
      // The sheet's «Оплата» column right after Stripe's 200, not at the
      // next scheduled run.
      const { orderId } = result;
      after(() => deliverOrderJobsSafely(orderId));
    } else if (!result.ok) {
      // Already kept in stripe_events; a retry would end the same way.
      console.error("Refund event not applied", {
        eventId: event.id,
        code: result.code,
      });
    }
    return received();
  } catch {
    // Stripe or Postgres failed: nothing was recorded, Stripe retries.
    console.error("Refund event not stored", {
      eventId: event.id,
      eventType: event.type,
    });
    return json(500, { ok: false });
  }
}

/** How a Checkout Session ended: paid, failed or expired. */
async function handleSessionEvent(event: Stripe.Event): Promise<Response> {
  let session;
  try {
    session = toPaymentSession(event.data.object as Stripe.Checkout.Session);
  } catch {
    // A session state this code does not know yet: Stripe retries, and the
    // event is handled once the code is updated.
    console.error("Unknown Checkout Session state", {
      eventId: event.id,
      eventType: event.type,
    });
    return json(500, { ok: false });
  }

  const paymentEvent = paymentEventFromSession(event.type, session, {
    eventId: event.id,
    at: new Date(event.created * 1000),
  });

  let result;
  try {
    result = await applyPaymentEvent(paymentEvent);
  } catch {
    // Postgres failed: nothing was half-written (one transaction), and
    // Stripe retries the event.
    console.error("Payment event not stored", {
      eventId: event.id,
      eventType: event.type,
    });
    return json(500, { ok: false });
  }

  // Just turned paid: Telegram and the sheet go right after Stripe's 200.
  // Only on "paid": already_paid means another path (the result page)
  // confirmed it and queued the delivery itself. Whatever after() does not
  // finish, the schedule delivers.
  if (result.ok && result.outcome === "paid" && paymentEvent.kind === "paid") {
    const { orderId } = paymentEvent;
    after(() => deliverOrderJobsSafely(orderId));
  }

  if (!result.ok) {
    console.error("Payment event rejected", {
      orderId: session.orderId,
      code: result.code,
      eventId: event.id,
    });
    // Stripe gets its 200 at once (a retry would be refused the same way);
    // the developer hears about the payment right after.
    const { code } = result;
    const orderId = session.orderId ?? "unknown";
    after(() => alertPaymentRejected(orderId, code, "webhook"));
  }

  return received();
}
