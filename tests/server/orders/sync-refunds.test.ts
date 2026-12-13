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
  RecordRefundResult,
  RefundTotals,
  StoredOrder,
} from "../../../src/server/orders/order-store";
import type { OrderSnapshot } from "../../../src/server/orders/order-snapshot";
import {
  refundState,
  syncRefundEvent,
  type RefundDeps,
} from "../../../src/server/orders/sync-refunds";

// A sample order: 26600 of goods and 1699 of delivery.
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

/** What a record applied: the event and the totals read under the lock. */
type AppliedRecord = {
  eventId: string;
  eventType: string;
  orderId: string;
} & RefundTotals;

/**
 * One order in a fake store and a fake Stripe. The store behaves the way
 * recordRefund is meant to (lock, one event once, ask Stripe, assign, sync
 * the sheet only on a change; a failure rolls the event back), so the tests
 * read the order's final state, not the calls.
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
    records: [] as AppliedRecord[],
    /** Runs once the order is locked, before Stripe is asked. */
    onLock: () => {},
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
      if (!current) throw new Error("no order");
      state.onLock();
      if (state.seenEvents.has(input.eventId)) {
        return { ok: true, outcome: "duplicate_event", orderId: input.orderId };
      }
      const refundable: PaymentStatus[] = [
        "paid",
        "partially_refunded",
        "refunded",
      ];
      if (!refundable.includes(current.paymentStatus)) {
        state.seenEvents.add(input.eventId);
        return { ok: false, code: "unexpected_state", orderId: input.orderId };
      }
      // A rejection here rolls the whole transaction back: the event is
      // not kept, so Stripe's retry is applied.
      const totals = await input.readTotals();
      state.seenEvents.add(input.eventId);
      state.records.push({
        eventId: input.eventId,
        eventType: input.eventType,
        orderId: input.orderId,
        ...totals,
      });
      if (
        current.amountRefunded === totals.amountRefunded &&
        current.paymentStatus === totals.paymentStatus
      ) {
        return { ok: true, outcome: "unchanged", orderId: input.orderId };
      }
      current = {
        ...current,
        amountRefunded: totals.amountRefunded,
        paymentStatus: totals.paymentStatus,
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
    /** The owner refunds `amount` more in the Dashboard; Stripe confirms it. */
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

// --- A partial refund of 5000, then the remaining 23299 ---------------------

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
  // The repeat is turned away before Stripe is asked again.
  assert.equal(w.state.stripeReads, 1);
});

test("the total is read once the order is locked, so a newer refund is never overwritten", async () => {
  const w = fakeWorld();
  w.refund(5_000);
  // Between finding the order and locking it, the owner refunds the rest
  // and that refund's event is applied first.
  w.state.onLock = () => {
    w.state.onLock = () => {};
    w.refund(23_299);
  };
  await syncRefundEvent(refundEvent(), w.deps);
  assert.equal(w.order()?.paymentStatus, "refunded");
  assert.equal(w.order()?.amountRefunded, TOTAL);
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
  const event = refundEvent();
  await assert.rejects(syncRefundEvent(event, w.deps));
  assert.equal(w.state.records.length, 0);
  assert.equal(w.order()?.paymentStatus, "paid");
  // Stripe's retry of the same event goes through.
  w.state.stripeDown = false;
  const retried = await syncRefundEvent(event, w.deps);
  assert.equal(retried.ok && retried.outcome, "updated");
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
