import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyPaymentEvent,
  paymentEventFromSession,
  reconcilePendingOrders,
  type ConfirmDeps,
  type PaymentEvent,
  type ReconcileDeps,
} from "../../../src/server/orders/confirm-payment";
import type { PaymentSession } from "../../../src/server/integrations/stripe";
import type {
  MarkOrderPaidInput,
  MarkOrderPaidResult,
  StoredOrder,
} from "../../../src/server/orders/order-store";

const at = new Date("2026-12-06T12:00:00.000Z");
const meta = { eventId: "evt_1", at };

const session = (overrides: Partial<PaymentSession> = {}): PaymentSession => ({
  id: "cs_test_1",
  orderId: "ord_1",
  status: "complete",
  paymentStatus: "paid",
  amountTotal: 28_299,
  currency: "pln",
  paymentIntentId: "pi_1",
  ...overrides,
});

const paid = (overrides: Partial<PaymentEvent> = {}) =>
  ({
    kind: "paid",
    eventId: "evt_1",
    eventType: "checkout.session.completed",
    orderId: "ord_1",
    sessionId: "cs_test_1",
    paymentIntentId: "pi_1",
    amountTotal: 28_299,
    currency: "pln",
    paidAt: at,
    ...overrides,
  }) as PaymentEvent;

/** Store fakes: they record calls and answer what the test sets. */
function fakeStore(
  options: {
    markResult?: MarkOrderPaidResult;
    closeResult?: boolean;
    fail?: boolean;
  } = {},
) {
  const marked: MarkOrderPaidInput[] = [];
  const closed: { orderId: string; to: string }[] = [];
  const deps: ConfirmDeps = {
    async markOrderPaid(input) {
      if (options.fail) throw new Error("connection terminated");
      marked.push(input);
      return options.markResult ?? { ok: true, outcome: "paid" };
    },
    async closeOrder(orderId, to) {
      if (options.fail) throw new Error("connection terminated");
      closed.push({ orderId, to });
      return options.closeResult ?? true;
    },
  };
  return { deps, marked, closed };
}

// --- Session event → our event --------------------------------------------

test("a completed, paid session is a payment with everything to check", () => {
  assert.deepEqual(
    paymentEventFromSession("checkout.session.completed", session(), meta),
    paid(),
  );
});

test("a completed session still waiting for the bank is not a payment yet", () => {
  assert.deepEqual(
    paymentEventFromSession(
      "checkout.session.completed",
      session({ paymentStatus: "unpaid" }),
      meta,
    ),
    { kind: "skip", reason: "not_paid_yet" },
  );
});

test("a later async success confirms the payment like a paid completion", () => {
  assert.deepEqual(
    paymentEventFromSession(
      "checkout.session.async_payment_succeeded",
      session(),
      { eventId: "evt_2", at },
    ),
    paid({
      eventId: "evt_2",
      eventType: "checkout.session.async_payment_succeeded",
    }),
  );
});

test("an async failure and an expired session close the order", () => {
  const expected = {
    eventId: "evt_1",
    orderId: "ord_1",
    sessionId: "cs_test_1",
  };
  assert.deepEqual(
    paymentEventFromSession(
      "checkout.session.async_payment_failed",
      session({ paymentStatus: "unpaid" }),
      meta,
    ),
    {
      kind: "failed",
      eventType: "checkout.session.async_payment_failed",
      ...expected,
    },
  );
  assert.deepEqual(
    paymentEventFromSession(
      "checkout.session.expired",
      session({ status: "expired", paymentStatus: "unpaid" }),
      meta,
    ),
    { kind: "expired", eventType: "checkout.session.expired", ...expected },
  );
});

test("a session without our order id is not ours", () => {
  assert.deepEqual(
    paymentEventFromSession(
      "checkout.session.completed",
      session({ orderId: null }),
      meta,
    ),
    { kind: "skip", reason: "not_ours" },
  );
});

test("a paid session without amount, currency or payment intent is incomplete", () => {
  for (const missing of [
    { amountTotal: null },
    { currency: null },
    { paymentIntentId: null },
  ]) {
    assert.deepEqual(
      paymentEventFromSession(
        "checkout.session.completed",
        session(missing),
        meta,
      ),
      { kind: "skip", reason: "incomplete" },
      JSON.stringify(missing),
    );
  }
});

test("other event types are ignored", () => {
  for (const type of ["payment_intent.succeeded", "charge.refunded", "x"]) {
    assert.deepEqual(paymentEventFromSession(type, session(), meta), {
      kind: "skip",
      reason: "ignored_type",
    });
  }
});

// --- Applying an event ------------------------------------------------------

test("a payment is stored with the payment intent for later refunds", async () => {
  const store = fakeStore();
  assert.deepEqual(await applyPaymentEvent(paid(), store.deps), {
    ok: true,
    outcome: "paid",
  });
  assert.deepEqual(store.marked, [
    {
      eventId: "evt_1",
      eventType: "checkout.session.completed",
      orderId: "ord_1",
      sessionId: "cs_test_1",
      paymentIntentId: "pi_1",
      amountTotal: 28_299,
      paidAt: at,
    },
  ]);
});

test("a repeated event or a second event for one payment confirms once", async () => {
  for (const outcome of ["duplicate_event", "already_paid"] as const) {
    const store = fakeStore({ markResult: { ok: true, outcome } });
    assert.deepEqual(await applyPaymentEvent(paid(), store.deps), {
      ok: true,
      outcome,
    });
  }
});

test("a payment in another currency is rejected before the store", async () => {
  const store = fakeStore();
  assert.deepEqual(
    await applyPaymentEvent(paid({ currency: "eur" }), store.deps),
    { ok: false, code: "currency_mismatch" },
  );
  assert.equal(store.marked.length, 0);
});

test("the store's refusals come back as codes to log", async () => {
  for (const code of [
    "order_not_found",
    "session_mismatch",
    "amount_mismatch",
    "unexpected_state",
  ] as const) {
    const store = fakeStore({ markResult: { ok: false, code } });
    assert.deepEqual(await applyPaymentEvent(paid(), store.deps), {
      ok: false,
      code,
    });
  }
});

test("a failure or expiry closes a pending order", async () => {
  for (const kind of ["failed", "expired"] as const) {
    const store = fakeStore();
    const event = {
      kind,
      eventId: "evt_1",
      eventType: "x",
      orderId: "ord_1",
      sessionId: "cs_test_1",
    } as PaymentEvent;
    assert.deepEqual(await applyPaymentEvent(event, store.deps), {
      ok: true,
      outcome: kind,
    });
    assert.deepEqual(store.closed, [{ orderId: "ord_1", to: kind }]);
  }
});

test("a late expiry does not undo a payment", async () => {
  const store = fakeStore({ closeResult: false });
  const event = {
    kind: "expired",
    eventId: "evt_1",
    eventType: "checkout.session.expired",
    orderId: "ord_1",
    sessionId: "cs_test_1",
  } as PaymentEvent;
  assert.deepEqual(await applyPaymentEvent(event, store.deps), {
    ok: true,
    outcome: "unchanged",
  });
});

test("an event with nothing to change touches nothing", async () => {
  const store = fakeStore();
  assert.deepEqual(
    await applyPaymentEvent(
      { kind: "skip", reason: "not_paid_yet" },
      store.deps,
    ),
    { ok: true, outcome: "skipped" },
  );
  assert.equal(store.marked.length + store.closed.length, 0);
});

test("a storage failure rejects, so Stripe retries the event", async () => {
  const store = fakeStore({ fail: true });
  await assert.rejects(applyPaymentEvent(paid(), store.deps));
  await assert.rejects(
    applyPaymentEvent(
      {
        kind: "expired",
        eventId: "evt_1",
        eventType: "checkout.session.expired",
        orderId: "ord_1",
        sessionId: "cs_test_1",
      },
      store.deps,
    ),
  );
});

// --- Reconciliation ---------------------------------------------------------

const now = new Date("2026-12-06T15:00:00.000Z");

const order = (orderId: string, stripeSessionId: string | null) =>
  ({
    orderId,
    stripeSessionId,
    paymentStatus: "pending",
    createdAt: new Date("2026-12-06T13:00:00.000Z"),
  }) as StoredOrder;

function reconcileWorld(
  orders: StoredOrder[],
  sessions: {
    read?: Record<string, PaymentSession | null | "unreachable">;
    found?: Record<string, PaymentSession | null | "unreachable">;
  },
  storeOptions: Parameters<typeof fakeStore>[0] = {},
) {
  const store = fakeStore(storeOptions);
  const asked: { olderThan?: Date } = {};
  const answer = (value: PaymentSession | null | "unreachable" | undefined) => {
    if (value === "unreachable") throw new Error("Stripe connection error");
    return value ?? null;
  };
  const deps: ReconcileDeps = {
    ...store.deps,
    async listStalePending(olderThan) {
      asked.olderThan = olderThan;
      return orders;
    },
    async readSession(id) {
      return answer(sessions.read?.[id]);
    },
    async findSession(o) {
      return answer(sessions.found?.[o.orderId]);
    },
    now: () => now,
  };
  return { deps, store, asked };
}

test("reconciliation looks at pending orders older than the session's hour", async () => {
  const world = reconcileWorld([], {});
  assert.deepEqual(await reconcilePendingOrders(world.deps), {
    checked: 0,
    outcomes: {},
    failures: 0,
  });
  assert.deepEqual(world.asked.olderThan, new Date("2026-12-06T14:00:00.000Z"));
});

test("a paid session whose webhook was lost is confirmed once", async () => {
  const world = reconcileWorld([order("ord_1", "cs_test_1")], {
    read: { cs_test_1: session() },
  });
  const report = await reconcilePendingOrders(world.deps);
  assert.deepEqual(report, { checked: 1, outcomes: { paid: 1 }, failures: 0 });
  assert.equal(world.store.marked.length, 1);
  assert.equal(world.store.marked[0].eventId, "reconcile:cs_test_1");
  assert.equal(world.store.marked[0].eventType, "checkout.session.completed");
  assert.deepEqual(world.store.marked[0].paidAt, now);
});

test("an expired session closes its order", async () => {
  const world = reconcileWorld([order("ord_1", "cs_test_1")], {
    read: {
      cs_test_1: session({ status: "expired", paymentStatus: "unpaid" }),
    },
  });
  const report = await reconcilePendingOrders(world.deps);
  assert.deepEqual(report.outcomes, { expired: 1 });
  assert.deepEqual(world.store.closed, [{ orderId: "ord_1", to: "expired" }]);
});

test("a session Stripe does not know closes its order", async () => {
  const world = reconcileWorld([order("ord_1", "cs_gone")], {
    read: { cs_gone: null },
  });
  const report = await reconcilePendingOrders(world.deps);
  assert.deepEqual(report.outcomes, { expired: 1 });
});

test("a payment still waiting for the bank is left pending", async () => {
  const world = reconcileWorld([order("ord_1", "cs_test_1")], {
    read: { cs_test_1: session({ paymentStatus: "unpaid" }) },
  });
  const report = await reconcilePendingOrders(world.deps);
  assert.deepEqual(report.outcomes, { skipped: 1 });
  assert.equal(world.store.marked.length + world.store.closed.length, 0);
});

test("a session still open is counted and left alone", async () => {
  const world = reconcileWorld([order("ord_1", "cs_test_1")], {
    read: { cs_test_1: session({ status: "open", paymentStatus: "unpaid" }) },
  });
  const report = await reconcilePendingOrders(world.deps);
  assert.deepEqual(report.outcomes, { still_open: 1 });
  assert.equal(world.store.closed.length, 0);
});

test("an order without a stored session: found and paid, or closed", async () => {
  const world = reconcileWorld([order("ord_1", null), order("ord_2", null)], {
    found: { ord_1: session({ id: "cs_found" }), ord_2: null },
  });
  const report = await reconcilePendingOrders(world.deps);
  assert.deepEqual(report.outcomes, { paid: 1, expired: 1 });
  assert.equal(world.store.marked[0].sessionId, "cs_found");
  assert.deepEqual(world.store.closed, [{ orderId: "ord_2", to: "expired" }]);
});

test("one order failing does not stop the others", async () => {
  const world = reconcileWorld(
    [order("ord_1", "cs_down"), order("ord_2", "cs_test_2")],
    {
      read: {
        cs_down: "unreachable",
        cs_test_2: session({ id: "cs_test_2", orderId: "ord_2" }),
      },
    },
  );
  const report = await reconcilePendingOrders(world.deps);
  assert.deepEqual(report, { checked: 2, outcomes: { paid: 1 }, failures: 1 });
});

test("a store refusal during reconciliation is reported by its code", async () => {
  const world = reconcileWorld(
    [order("ord_1", "cs_test_1")],
    { read: { cs_test_1: session() } },
    { markResult: { ok: false, code: "amount_mismatch" } },
  );
  const report = await reconcilePendingOrders(world.deps);
  assert.deepEqual(report.outcomes, { amount_mismatch: 1 });
});

test("a refused payment found by reconciliation reaches the developer once per order", async () => {
  const world = reconcileWorld(
    [order("ord_1", "cs_test_1")],
    { read: { cs_test_1: session() } },
    { markResult: { ok: false, code: "amount_mismatch" } },
  );
  const signals: { orderId: string; code: string }[] = [];
  world.deps.onRejected = async (orderId, code) => {
    signals.push({ orderId, code });
  };
  await reconcilePendingOrders(world.deps);
  assert.deepEqual(signals, [{ orderId: "ord_1", code: "amount_mismatch" }]);
});

test("a currency refusal is not signalled by every reconciliation run", async () => {
  const world = reconcileWorld([order("ord_1", "cs_test_1")], {
    read: { cs_test_1: session({ currency: "eur" }) },
  });
  const signals: string[] = [];
  world.deps.onRejected = async (_orderId, code) => {
    signals.push(code);
  };
  const report = await reconcilePendingOrders(world.deps);
  assert.deepEqual(report.outcomes, { currency_mismatch: 1 });
  assert.deepEqual(signals, []);
});

test("a confirmed or closed order sends no signal", async () => {
  const world = reconcileWorld(
    [order("ord_1", "cs_test_1"), order("ord_2", "cs_gone")],
    {
      read: { cs_test_1: session(), cs_gone: null },
    },
  );
  let signals = 0;
  world.deps.onRejected = async () => {
    signals += 1;
  };
  await reconcilePendingOrders(world.deps);
  assert.equal(signals, 0);
});
