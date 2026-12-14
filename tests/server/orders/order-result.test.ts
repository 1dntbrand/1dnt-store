import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getOrderResult,
  type ResultDeps,
} from "../../../src/server/orders/get-order-result";
import {
  signResultToken,
  verifyResultToken,
} from "../../../src/server/orders/result-token";
import type { PaymentSession } from "../../../src/server/integrations/stripe";
import type { PaymentEvent } from "../../../src/server/orders/confirm-payment";
import type {
  PaymentStatus,
  StoredOrder,
} from "../../../src/server/orders/order-store";

const secret = "result-test-secret";
const now = new Date("2026-12-07T12:00:00.000Z");
const nowSeconds = now.getTime() / 1000;
const expires = nowSeconds + 3600;

// --- Token -------------------------------------------------------------------

test("a token signed for this order and expiry is valid until it expires", () => {
  const token = signResultToken("ord_1", expires, secret);
  assert.equal(verifyResultToken("ord_1", expires, token, now, secret), true);
  // The last valid second, then expired.
  const atExpiry = new Date(expires * 1000);
  assert.equal(
    verifyResultToken("ord_1", expires, token, atExpiry, secret),
    true,
  );
  const after = new Date((expires + 1) * 1000);
  assert.equal(
    verifyResultToken("ord_1", expires, token, after, secret),
    false,
  );
});

test("another order, another expiry or another secret do not pass", () => {
  const token = signResultToken("ord_1", expires, secret);
  assert.equal(verifyResultToken("ord_2", expires, token, now, secret), false);
  assert.equal(
    verifyResultToken("ord_1", expires + 60, token, now, secret),
    false,
  );
  assert.equal(verifyResultToken("ord_1", expires, token, now, "other"), false);
});

test("a changed, shortened or empty token does not pass and does not throw", () => {
  const token = signResultToken("ord_1", expires, secret);
  const changed = (token[0] === "A" ? "B" : "A") + token.slice(1);
  for (const bad of [changed, token.slice(1), `${token}x`, "", "не токен"]) {
    assert.equal(
      verifyResultToken("ord_1", expires, bad, now, secret),
      false,
      bad,
    );
  }
});

// --- Order result -------------------------------------------------------------

const order = (
  paymentStatus: PaymentStatus,
  stripeSessionId: string | null = "cs_test_1",
) =>
  ({
    orderId: "ord_1",
    paymentStatus,
    stripeSessionId,
    amountTotal: 28_299,
    snapshot: {
      items: [
        { id: "base/collar/khaki/S", qty: 1, title: "x", contact: "secret" },
        { id: "base/leash/black/1.5", qty: 2, title: "y" },
      ],
      contact: { email: "anna@example.com" },
      pickupPoint: { address: "Marszałkowska 1" },
    },
  }) as unknown as StoredOrder;

const paidSession: PaymentSession = {
  id: "cs_test_1",
  orderId: "ord_1",
  status: "complete",
  paymentStatus: "paid",
  amountTotal: 28_299,
  currency: "pln",
  paymentIntentId: "pi_1",
};

/** A store whose order changes when confirm() is applied. */
function world(
  start: StoredOrder | null,
  options: {
    session?: PaymentSession | null | "unreachable";
    confirmTo?: PaymentStatus;
    confirmFails?: boolean;
  } = {},
) {
  let current = start;
  const confirmed: PaymentEvent[] = [];
  const asked: string[] = [];
  const deps: ResultDeps = {
    async readOrder(id) {
      return current && current.orderId === id ? current : null;
    },
    async readSession(id) {
      asked.push(id);
      if (options.session === "unreachable") throw new Error("Stripe down");
      return options.session === undefined ? paidSession : options.session;
    },
    async confirm(event) {
      if (options.confirmFails) throw new Error("Postgres down");
      confirmed.push(event);
      if (current && options.confirmTo) {
        current = { ...current, paymentStatus: options.confirmTo };
      }
      return { ok: true, outcome: "paid" };
    },
    now: () => now,
    secret,
  };
  return { deps, confirmed, asked };
}

const link = (orderId = "ord_1", expiresAt = expires) => ({
  order: orderId,
  expires: String(expiresAt),
  token: signResultToken(orderId, expiresAt, secret),
});

test("a paid order shows its number, total and lines, nothing private", async () => {
  const { deps } = world(order("paid"));
  const result = await getOrderResult(link(), deps);
  assert.deepEqual(result, {
    status: "paid",
    orderId: "ord_1",
    total: 28_299,
    lines: [
      { id: "base/collar/khaki/S", qty: 1 },
      { id: "base/leash/black/1.5", qty: 2 },
    ],
  });
  const text = JSON.stringify(result);
  assert.ok(!text.includes("anna@example.com") && !text.includes("Marszałk"));
});

test("refunds still read as paid: the payment happened", async () => {
  for (const status of ["partially_refunded", "refunded"] as const) {
    const result = await getOrderResult(link(), world(order(status)).deps);
    assert.equal(result.status, "paid", status);
  }
});

test("expired and failed orders read as failed", async () => {
  for (const status of ["expired", "failed"] as const) {
    const result = await getOrderResult(link(), world(order(status)).deps);
    assert.equal(result.status, "failed", status);
  }
});

test("a wrong, changed or expired link reads like a missing order", async () => {
  const good = link();
  const cases = [
    { ...good, token: signResultToken("ord_1", expires, "other") },
    { ...good, expires: String(expires + 60) },
    { ...good, order: "ord_2" },
    link("ord_1", nowSeconds - 1),
    { ...good, token: null },
    { ...good, expires: "soon" },
    { ...good, order: "../../etc" },
    {},
  ];
  for (const query of cases) {
    const { deps } = world(order("paid"));
    assert.deepEqual(
      await getOrderResult(query, deps),
      { status: "not_found" },
      JSON.stringify(query),
    );
  }
});

test("a valid link to an order that does not exist reads the same", async () => {
  const { deps } = world(null);
  assert.deepEqual(await getOrderResult(link(), deps), {
    status: "not_found",
  });
});

test("the store is not asked when the link is wrong", async () => {
  let reads = 0;
  const { deps } = world(order("paid"));
  const counting: ResultDeps = {
    ...deps,
    async readOrder(id) {
      reads += 1;
      return deps.readOrder(id);
    },
  };
  await getOrderResult({ ...link(), token: "x".repeat(43) }, counting);
  assert.equal(reads, 0);
});

test("pending with a paid session: confirmed on return, shown as paid", async () => {
  const w = world(order("pending"), { confirmTo: "paid" });
  const result = await getOrderResult(link(), w.deps);
  assert.equal(result.status, "paid");
  assert.equal(w.confirmed.length, 1);
  const event = w.confirmed[0];
  assert.equal(event.kind, "paid");
  if (event.kind === "paid") {
    assert.equal(event.eventId, "return:cs_test_1");
    assert.equal(event.eventType, "checkout.session.completed");
    assert.deepEqual(event.paidAt, now);
  }
});

test("pending while the bank still confirms: stays pending", async () => {
  const w = world(order("pending"), {
    session: { ...paidSession, paymentStatus: "unpaid" },
  });
  const result = await getOrderResult(link(), w.deps);
  assert.equal(result.status, "pending");
  // The event is a skip; applying it changes nothing.
  assert.ok(w.confirmed.every((event) => event.kind === "skip"));
});

test("pending with an expired session: closed and shown as failed", async () => {
  const w = world(order("pending"), {
    session: { ...paidSession, status: "expired", paymentStatus: "unpaid" },
    confirmTo: "expired",
  });
  const result = await getOrderResult(link(), w.deps);
  assert.equal(result.status, "failed");
  assert.equal(w.confirmed[0].kind, "expired");
});

test("an open session is not touched: the shopper may still pay", async () => {
  const w = world(order("pending"), {
    session: { ...paidSession, status: "open", paymentStatus: "unpaid" },
  });
  assert.equal((await getOrderResult(link(), w.deps)).status, "pending");
  assert.equal(w.confirmed.length, 0);
});

test("Stripe or the store failing on return leaves the page at pending", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const options of [
    { session: "unreachable" as const },
    { confirmFails: true },
  ]) {
    const w = world(order("pending"), options);
    assert.equal(
      (await getOrderResult(link(), w.deps)).status,
      "pending",
      JSON.stringify(options),
    );
  }
});

test("only a pending order with a session asks Stripe", async () => {
  for (const [start, expectAsk] of [
    [order("paid"), false],
    [order("expired"), false],
    [order("pending", null), false],
    [order("pending"), true],
  ] as const) {
    const w = world(start);
    await getOrderResult(link(), w.deps);
    assert.equal(w.asked.length > 0, expectAsk, start.paymentStatus);
  }
});

test("over the visitor's limit, Stripe is not asked and the page shows what the store knows", async () => {
  const w = world(order("pending"), { confirmTo: "paid" });
  let checks = 0;
  const limited: ResultDeps = {
    ...w.deps,
    mayAskStripe: async () => {
      checks += 1;
      return false;
    },
  };
  assert.equal((await getOrderResult(link(), limited)).status, "pending");
  assert.equal(checks, 1);
  assert.deepEqual(w.asked, []);
  assert.equal(w.confirmed.length, 0);
});

test("the limit is counted only when Stripe would be asked", async () => {
  for (const start of [order("paid"), order("pending", null)]) {
    const w = world(start);
    let checks = 0;
    await getOrderResult(link(), {
      ...w.deps,
      mayAskStripe: async () => {
        checks += 1;
        return true;
      },
    });
    assert.equal(checks, 0, start.paymentStatus);
  }
});
