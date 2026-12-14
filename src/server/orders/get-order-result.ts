import { after } from "next/server";
import type { OrderResult } from "@/domain/commerce/order-result";
import type { PaymentSession } from "../integrations/stripe";
import { readPaymentSession } from "../integrations/stripe";
import {
  applyPaymentEvent,
  paymentEventFromSession,
  type ApplyResult,
  type PaymentEvent,
} from "./confirm-payment";
import { deliverOrderJobsSafely } from "./deliver-notifications";
import {
  checkClientLimit,
  checkResultRateLimit,
  rateLimitsApply,
} from "../integrations/rate-limit";
import { errorSummary } from "../http/error-summary";
import { getOrderById, type StoredOrder } from "./order-store";
import { alertPaymentRejected, reportsRejection } from "./payment-alerts";
import { verifyResultToken } from "./result-token";

// What the result page may show about an order: enough for the shopper to
// know where the payment stands, nothing a stranger could use. The link is
// signed (result-token.ts); a wrong, changed or expired link reads exactly
// like an order that does not exist.

export type { OrderResult, ResultLine } from "@/domain/commerce/order-result";

/** The query of the result link, as it arrives: any field may be missing. */
export type ResultQuery = {
  order?: string | null;
  expires?: string | null;
  token?: string | null;
};

export type ResultDeps = {
  readOrder: (orderId: string) => Promise<StoredOrder | null>;
  /** null when Stripe does not know the id; rejects when unreachable. */
  readSession: (sessionId: string) => Promise<PaymentSession | null>;
  /** The webhook's own path. Rejects when Postgres fails. */
  confirm: (event: PaymentEvent) => Promise<ApplyResult>;
  now: () => Date;
  /** Whether this visitor may make us ask Stripe now; asked only for an
   * order still pending. Left out: always. */
  mayAskStripe?: () => Promise<boolean>;
  /** Tests pass one; the page uses RESULT_TOKEN_SECRET. */
  secret?: string;
};

export const resultDeps: ResultDeps = {
  readOrder: getOrderById,
  readSession: readPaymentSession,
  confirm: async (event) => {
    const result = await applyPaymentEvent(event);
    // The page may confirm before the webhook, which then gets
    // already_paid and queues nothing: deliver from here, after the page.
    if (result.ok && result.outcome === "paid" && event.kind === "paid") {
      const { orderId } = event;
      after(() => deliverOrderJobsSafely(orderId));
    }
    // A refused payment reaches the developer's chat after the page.
    if (
      !result.ok &&
      "orderId" in event &&
      reportsRejection(result.code, "return")
    ) {
      const { orderId } = event;
      const { code } = result;
      after(() => alertPaymentRejected(orderId, code, "return"));
    }
    return result;
  },
  now: () => new Date(),
};

/**
 * The result deps for one visitor: in Production, the Stripe check counts
 * against their limit (checkResultRateLimit). Over it, the page shows what
 * the store knows, and the webhook or the next check moves it on. If the
 * limit cannot be checked, Stripe is asked all the same: a shopper must not
 * be kept waiting by a Redis outage.
 */
export function resultDepsFor(clientKey: string | null): ResultDeps {
  if (!rateLimitsApply()) return resultDeps;
  return {
    ...resultDeps,
    mayAskStripe: async () => {
      const verdict = await checkClientLimit(checkResultRateLimit, clientKey);
      if (verdict.status === "unknown" && verdict.reason === "unavailable") {
        console.error("Result rate limit skipped", errorSummary(verdict.error));
      }
      return verdict.status !== "over";
    },
  };
}

const notFound: OrderResult = { status: "not_found" };

/** Reads the signed link's order; asks Stripe itself while it is pending. */
export async function getOrderResult(
  query: ResultQuery,
  deps: ResultDeps = resultDeps,
): Promise<OrderResult> {
  const orderId = query.order ?? "";
  const expiresText = query.expires ?? "";
  const token = query.token ?? "";
  if (
    !/^[\w-]{1,64}$/.test(orderId) ||
    !/^\d{1,12}$/.test(expiresText) ||
    token.length === 0 ||
    token.length > 128
  ) {
    return notFound;
  }
  const now = deps.now();
  const valid =
    deps.secret === undefined
      ? verifyResultToken(orderId, Number(expiresText), token, now)
      : verifyResultToken(
          orderId,
          Number(expiresText),
          token,
          now,
          deps.secret,
        );
  if (!valid) return notFound;

  let order = await deps.readOrder(orderId);
  if (!order) return notFound;

  // Confirmation on return: the webhook may be late or lost.
  if (
    order.paymentStatus === "pending" &&
    order.stripeSessionId &&
    (await (deps.mayAskStripe?.() ?? true))
  ) {
    try {
      const session = await deps.readSession(order.stripeSessionId);
      if (session && session.status !== "open") {
        const eventType =
          session.status === "complete"
            ? "checkout.session.completed"
            : "checkout.session.expired";
        await deps.confirm(
          paymentEventFromSession(eventType, session, {
            eventId: `return:${session.id}`,
            at: now,
          }),
        );
        order = (await deps.readOrder(orderId)) ?? order;
      }
    } catch {
      // Stripe or Postgres is down: the page shows "waiting" and asks again.
      console.error("Confirmation on return failed", { orderId });
    }
  }

  const status =
    order.paymentStatus === "pending"
      ? "pending"
      : order.paymentStatus === "expired" || order.paymentStatus === "failed"
        ? "failed"
        : "paid";
  return {
    status,
    orderId: order.orderId,
    total: order.amountTotal,
    lines: order.snapshot.items.map((item) => ({ id: item.id, qty: item.qty })),
  };
}
