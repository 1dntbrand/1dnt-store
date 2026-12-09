import { after } from "next/server";
import type Stripe from "stripe";
import {
  constructWebhookEvent,
  toPaymentSession,
} from "@/server/integrations/stripe";
import {
  applyPaymentEvent,
  isHandledEventType,
  paymentEventFromSession,
} from "@/server/orders/confirm-payment";
import { deliverOrderJobsSafely } from "@/server/orders/deliver-notifications";
import { alertPaymentRejected } from "@/server/orders/payment-alerts";

const json = (status: number, body: object) => Response.json(body, { status });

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

  if (!isHandledEventType(event.type)) {
    return json(200, { received: true });
  }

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

  try {
    const result = await applyPaymentEvent(paymentEvent);

    // Just turned paid: Telegram and the sheet go right after Stripe's 200.
    // Only on "paid": already_paid means another path (the result page)
    // confirmed it and queued the delivery itself. Whatever after() does
    // not finish, the schedule delivers.
    if (
      result.ok &&
      result.outcome === "paid" &&
      paymentEvent.kind === "paid"
    ) {
      const { orderId } = paymentEvent;
      after(() => deliverOrderJobsSafely(orderId));
    }

    if (!result.ok) {
      console.error("Payment event rejected", {
        orderId: session.orderId,
        code: result.code,
        eventId: event.id,
      });
      // Stripe gets its 200 at once (a retry would be refused the same
      // way); the developer hears about the payment right after.
      const { code } = result;
      const orderId = session.orderId ?? "unknown";
      after(() => alertPaymentRejected(orderId, code, "webhook"));
    }

    return json(200, { received: true });
  } catch {
    // Postgres failed: nothing was half-written (one transaction), and
    // Stripe retries the event.
    console.error("Payment event not stored", {
      eventId: event.id,
      eventType: event.type,
    });
    return json(500, { ok: false });
  }
}
