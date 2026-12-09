import assert from "node:assert/strict";
import { test } from "node:test";
import type Stripe from "stripe";
import {
  isRefundEventType,
  toRefundEvent,
  type RefundEvent,
} from "../../../src/server/integrations/stripe";
import type {
  PaymentStatus,
  RecordRefundInput,
  RecordRefundResult,
  StoredOrder,
} from "../../../src/server/orders/order-store";
import type { OrderSnapshot } from "../../../src/server/orders/order-snapshot";
import {
  refundState,
  syncRefundEvent,
  type RefundDeps,
} from "../../../src/server/orders/sync-refunds";

// The exercise's order: 26600 of goods and 1699 of delivery.
const TOTAL = 28_299;
const at = new Date("2026-12-09T12:00:00.000Z");

const order = (overrides: Partial<StoredOrder> = {}): StoredOrder => ({
  orderId: "ord_1",
  attemptId: "att_1",
  snapshot: {} as OrderSnapshot,
  amountTotal: TOTAL,
  paymentStatus: "paid",
  amountRefunded: 0,
  stripeSessionId: "cs_test_1",
  stripePaymentIntentId: "pi_1",
  paidAt: at,
  createdAt: at,
  updatedAt: at,
  ...overrides,
});

let nextEvent = 1;
const refundEvent = (overrides: Partial<RefundEvent> = {}): RefundEvent => ({
  eventId: `evt_${nextEvent++}`,
  eventType: "charge.refunded",
  paymentIntentId: "pi_1",
  ...overrides,
});

/**
 * One order in a fake store and a fake Stripe. The store behaves the way
 * recordRefund is meant to (one event once, assign, sync the sheet only on
 * a change), so the tests read the order's final state, not the calls.
 */
function fakeWorld(stored: StoredOrder | null = order()) {
  let current = stored;
  const state = {
    /** What Stripe reports as confirmed refunds right now. */
    stripeRefunded: 0,
    stripeDown: false,
    storeDown: false,
    seenEvents: new Set<string>(),
    sheetSyncs: 0,
    unmatched: [] as { eventId: string; eventType: string }[],
    stripeReads: 0,
    records: [] as RecordRefundInput[],
  };

  const deps: RefundDeps = {
    async findOrder(paymentIntentId) {
      if (state.storeDown) throw new Error("connection terminated");
      return current?.stripePaymentIntentId === paymentIntentId
        ? current
        : null;
    },
    async readRefunded() {
      state.stripeReads += 1;
      if (state.stripeDown) throw new Error("Stripe is unreachable");
      return state.stripeRefunded;
    },
    async record(input): Promise<RecordRefundResult> {
      if (state.storeDown) throw new Error("connection terminated");
      state.records.push(input);
      if (!current) throw new Error("no order");
      if (state.seenEvents.has(input.eventId)) {
        return { ok: true, outcome: "duplicate_event", orderId: input.orderId };
      }
      state.seenEvents.add(input.eventId);
      const refundable: PaymentStatus[] = [
        "paid",
        "partially_refunded",
        "refunded",
      ];
      if (!refundable.includes(current.paymentStatus)) {
        return { ok: false, code: "unexpected_state", orderId: input.orderId };
      }
      if (
        current.amountRefunded === input.amountRefunded &&
        current.paymentStatus === input.paymentStatus
      ) {
        return { ok: true, outcome: "unchanged", orderId: input.orderId };
      }
      current = {
        ...current,
        amountRefunded: input.amountRefunded,
        paymentStatus: input.paymentStatus,
      };
      state.sheetSyncs += 1;
      return { ok: true, outcome: "updated", orderId: input.orderId };
    },
    async recordUnmatched(event) {
      if (state.storeDown) throw new Error("connection terminated");
      state.unmatched.push(event);
    },
  };

  return {
    deps,
    state,
    order: () => current,
    /** Nadya refunds `amount` more in the Dashboard; Stripe confirms it. */
    refund(amount: number) {
      state.stripeRefunded += amount;
    },
  };
}

// --- What a refund total means ----------------------------------------------

test("nothing refunded leaves the order paid", () => {
  assert.deepEqual(refundState(TOTAL, 0), {
    paymentStatus: "paid",
    amountRefunded: 0,
  });
});

test("part of the total is a partial refund", () => {
  assert.deepEqual(refundState(TOTAL, 5_000), {
    paymentStatus: "partially_refunded",
    amountRefunded: 5_000,
  });
  assert.equal(
    refundState(TOTAL, TOTAL - 1).paymentStatus,
    "partially_refunded",
  );
});

test("the whole total is a full refund, and more is never less than full", () => {
  assert.deepEqual(refundState(TOTAL, TOTAL), {
    paymentStatus: "refunded",
    amountRefunded: TOTAL,
  });
  assert.equal(refundState(TOTAL, TOTAL + 1).paymentStatus, "refunded");
});

// --- The exercise: 5000, then the remaining 23299 ---------------------------

test("a partial refund, then the rest: partially_refunded, then refunded", async () => {
  const w = fakeWorld();

  w.refund(5_000);
  const first = await syncRefundEvent(refundEvent(), w.deps);
  assert.deepEqual(first, { ok: true, outcome: "updated", orderId: "ord_1" });
  assert.equal(w.order()?.paymentStatus, "partially_refunded");
  assert.equal(w.order()?.amountRefunded, 5_000);

  w.refund(23_299);
  await syncRefundEvent(refundEvent(), w.deps);
  assert.equal(w.order()?.paymentStatus, "refunded");
  assert.equal(w.order()?.amountRefunded, TOTAL);
  // The sheet's «Оплата» column is rewritten after each refund.
  assert.equal(w.state.sheetSyncs, 2);
});

test("the same event twice does not double the refund", async () => {
  const w = fakeWorld();
  w.refund(5_000);
  const event = refundEvent();
  await syncRefundEvent(event, w.deps);
  const again = await syncRefundEvent(event, w.deps);
  assert.equal(again.ok && again.outcome, "duplicate_event");
  assert.equal(w.order()?.amountRefunded, 5_000);
  // Each call passed Stripe's total, never a sum of the two.
  assert.deepEqual(
    w.state.records.map((r) => r.amountRefunded),
    [5_000, 5_000],
  );
});

test("events out of order end in the same state", async () => {
  const w = fakeWorld();
  const first = refundEvent();
  const second = refundEvent();
  // Both refunds are made before either event arrives…
  w.refund(5_000);
  w.refund(23_299);
  // …and the second refund's event comes first.
  await syncRefundEvent(second, w.deps);
  const late = await syncRefundEvent(first, w.deps);
  assert.equal(late.ok && late.outcome, "unchanged");
  assert.equal(w.order()?.paymentStatus, "refunded");
  assert.equal(w.order()?.amountRefunded, TOTAL);
  assert.equal(w.state.sheetSyncs, 1);
});

test("charge.refunded and refund.updated for one refund change it once", async () => {
  const w = fakeWorld();
  w.refund(5_000);
  await syncRefundEvent(refundEvent({ eventType: "charge.refunded" }), w.deps);
  const update = await syncRefundEvent(
    refundEvent({ eventType: "refund.updated" }),
    w.deps,
  );
  assert.equal(update.ok && update.outcome, "unchanged");
  assert.equal(w.state.sheetSyncs, 1);
});

test("a refund that failed later brings the order back to paid", async () => {
  const w = fakeWorld(
    order({ paymentStatus: "partially_refunded", amountRefunded: 5_000 }),
  );
  // Stripe no longer counts it: the bank sent the money back.
  await syncRefundEvent(refundEvent({ eventType: "refund.updated" }), w.deps);
  assert.equal(w.order()?.paymentStatus, "paid");
  assert.equal(w.order()?.amountRefunded, 0);
});

test("the record carries the event and what the total means", async () => {
  const w = fakeWorld();
  w.refund(5_000);
  await syncRefundEvent(
    refundEvent({ eventId: "evt_r1", eventType: "refund.updated" }),
    w.deps,
  );
  assert.deepEqual(w.state.records, [
    {
      eventId: "evt_r1",
      eventType: "refund.updated",
      orderId: "ord_1",
      amountRefunded: 5_000,
      paymentStatus: "partially_refunded",
    },
  ]);
});

// --- Not ours, or not now ---------------------------------------------------

test("a payment we do not know is kept for review, Stripe is not asked", async () => {
  const w = fakeWorld();
  const result = await syncRefundEvent(
    refundEvent({ eventId: "evt_x", paymentIntentId: "pi_other" }),
    w.deps,
  );
  assert.deepEqual(result, { ok: false, code: "order_not_found" });
  assert.deepEqual(w.state.unmatched, [
    { eventId: "evt_x", eventType: "charge.refunded" },
  ]);
  assert.equal(w.state.stripeReads, 0);
  assert.equal(w.state.records.length, 0);
});

test("an event without a payment is kept for review too", async () => {
  const w = fakeWorld();
  const result = await syncRefundEvent(
    refundEvent({ eventId: "evt_y", paymentIntentId: null }),
    w.deps,
  );
  assert.deepEqual(result, { ok: false, code: "order_not_found" });
  assert.equal(w.state.unmatched.length, 1);
  assert.equal(w.state.stripeReads, 0);
});

test("an order that is not paid is reported, not changed", async () => {
  const w = fakeWorld(order({ paymentStatus: "expired" }));
  w.refund(5_000);
  const result = await syncRefundEvent(refundEvent(), w.deps);
  assert.deepEqual(result, {
    ok: false,
    code: "unexpected_state",
    orderId: "ord_1",
  });
  assert.equal(w.order()?.paymentStatus, "expired");
});

test("Stripe unreachable: the error reaches the webhook, nothing is recorded", async () => {
  const w = fakeWorld();
  w.refund(5_000);
  w.state.stripeDown = true;
  await assert.rejects(syncRefundEvent(refundEvent(), w.deps));
  assert.equal(w.state.records.length, 0);
  assert.equal(w.order()?.paymentStatus, "paid");
});

test("Postgres down: the error reaches the webhook for Stripe to retry", async () => {
  const w = fakeWorld();
  w.refund(5_000);
  w.state.storeDown = true;
  await assert.rejects(syncRefundEvent(refundEvent(), w.deps));
});

// --- The Stripe event, as the adapter reads it ------------------------------

test("only refund events take the refund path", () => {
  assert.equal(isRefundEventType("charge.refunded"), true);
  assert.equal(isRefundEventType("refund.updated"), true);
  assert.equal(isRefundEventType("checkout.session.completed"), false);
  assert.equal(isRefundEventType("charge.succeeded"), false);
});

test("a charge and a refund both name their payment", () => {
  const charge = {
    id: "evt_c",
    type: "charge.refunded",
    data: { object: { object: "charge", payment_intent: "pi_1" } },
  } as unknown as Stripe.Event;
  const refund = {
    id: "evt_r",
    type: "refund.updated",
    data: { object: { object: "refund", payment_intent: { id: "pi_2" } } },
  } as unknown as Stripe.Event;
  const bare = {
    id: "evt_b",
    type: "charge.refunded",
    data: { object: { object: "charge", payment_intent: null } },
  } as unknown as Stripe.Event;
  assert.deepEqual(toRefundEvent(charge), {
    eventId: "evt_c",
    eventType: "charge.refunded",
    paymentIntentId: "pi_1",
  });
  assert.equal(toRefundEvent(refund).paymentIntentId, "pi_2");
  assert.equal(toRefundEvent(bare).paymentIntentId, null);
});
