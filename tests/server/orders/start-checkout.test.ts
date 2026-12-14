import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { parseCheckoutInput } from "../../../src/server/orders/checkout-input";
import type { StoredOrder } from "../../../src/server/orders/order-store";
import {
  requestFingerprint,
  startCheckout,
  type StartCheckoutDeps,
} from "../../../src/server/orders/start-checkout";
import type { CheckoutSessionState } from "../../../src/server/integrations/stripe";

const attemptId = "72d9de90-b0da-4db1-b26a-cc9ae987c450";
const createdAt = "2026-11-18T12:00:00.000Z";

const collar = {
  collection: "base",
  kind: "collar",
  colour: "khaki",
  size: "S",
  qty: 1,
};
const leash = {
  collection: "base",
  kind: "leash",
  colour: "black",
  size: "1.5",
  qty: 1,
};

const request = (overrides: Record<string, unknown> = {}) => ({
  attemptId,
  contact: {
    firstName: "Anna",
    lastName: "Nowak",
    email: "ann@example.com",
    phone: "+48500600700",
  },
  language: "pl",
  pickupPointId: "KRA01A",
  termsAccepted: true,
  items: [collar, leash],
  ...overrides,
});

const verifiedPoint = {
  id: "KRA01A",
  country: "PL" as const,
  type: "parcel_locker",
  address: "ul. Testowa 1, 30-001 Kraków",
};

const parsed = (body: unknown) => {
  const result = parseCheckoutInput(body);
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
};

const fingerprintOf = (overrides: Record<string, unknown> = {}) =>
  requestFingerprint(parsed(request(overrides)));

/** Lets other pending work run, so concurrent calls interleave. */
const yieldTurn = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Postgres, InPost and Stripe in memory. Orders behave like
 * INSERT … ON CONFLICT (attempt_id); Stripe returns the same session for the
 * same order, as an idempotent request does, and refuses a session less
 * than 30 minutes before the order's one-hour expiry.
 */
function world() {
  const rows = new Map<string, { order: StoredOrder; fingerprint: string }>();
  const stripe = new Map<string, CheckoutSessionState>();
  const calls = {
    verify: 0,
    save: 0,
    open: [] as string[],
    read: [] as string[],
    find: [] as string[],
    attach: [] as [string, string][],
    close: [] as string[],
    expire: [] as string[],
  };
  let ids = 0;
  let clock = new Date(createdAt);
  const byOrderId = (orderId: string) =>
    [...rows.values()].find((row) => row.order.orderId === orderId);
  const minutesSince = (order: StoredOrder, now: Date) =>
    (now.getTime() - order.createdAt.getTime()) / 60_000;

  const deps: StartCheckoutDeps = {
    async findAttempt(id, fingerprint) {
      await yieldTurn();
      const row = rows.get(id);
      if (!row) return { status: "none" };
      if (row.fingerprint !== fingerprint) return { status: "conflict" };
      return { status: "found", order: structuredClone(row.order) };
    },
    async saveOrder({ attemptId: id, requestFingerprint: fp, snapshot }) {
      calls.save += 1;
      await yieldTurn();
      const existing = rows.get(id);
      if (existing)
        return existing.fingerprint === fp
          ? { ok: true, created: false, order: structuredClone(existing.order) }
          : { ok: false, code: "attempt_conflict" };
      const order: StoredOrder = {
        orderId: snapshot.orderId,
        attemptId: id,
        snapshot,
        amountTotal: snapshot.total,
        paymentStatus: "pending",
        amountRefunded: 0,
        stripeSessionId: null,
        stripePaymentIntentId: null,
        paidAt: null,
        createdAt: new Date(snapshot.createdAt),
        updatedAt: new Date(snapshot.createdAt),
      };
      rows.set(id, { order, fingerprint: fp });
      return { ok: true, created: true, order: structuredClone(order) };
    },
    async attachSession(orderId, sessionId) {
      calls.attach.push([orderId, sessionId]);
      await yieldTurn();
      const row = byOrderId(orderId);
      if (!row || row.order.paymentStatus !== "pending") return false;
      if (row.order.stripeSessionId && row.order.stripeSessionId !== sessionId)
        return false;
      row.order.stripeSessionId = sessionId;
      return true;
    },
    async closeOrder(orderId) {
      calls.close.push(orderId);
      const row = byOrderId(orderId);
      if (!row || row.order.paymentStatus !== "pending") return false;
      row.order.paymentStatus = "expired";
      return true;
    },
    async verifyPickup() {
      calls.verify += 1;
      await yieldTurn();
      return { ok: true, point: verifiedPoint };
    },
    async openSession(order, now) {
      calls.open.push(order.orderId);
      await yieldTurn();
      // createCheckoutSession refuses a late call before reaching Stripe.
      if (minutesSince(order, now) > 30)
        return { ok: false, code: "attempt_expired" };
      const existing = stripe.get(order.orderId);
      if (existing)
        return { ok: true, sessionId: existing.id, url: existing.url! };
      const session: CheckoutSessionState = {
        id: `cs_test_${order.orderId}`,
        url: `https://checkout.stripe.com/c/pay/cs_test_${order.orderId}`,
        status: "open",
      };
      stripe.set(order.orderId, session);
      return { ok: true, sessionId: session.id, url: session.url! };
    },
    async readSession(sessionId) {
      calls.read.push(sessionId);
      return (
        [...stripe.values()].find((session) => session.id === sessionId) ?? null
      );
    },
    async findSession(order) {
      calls.find.push(order.orderId);
      return stripe.get(order.orderId) ?? null;
    },
    async findReplacedOrder(id) {
      const row = rows.get(id);
      return row ? structuredClone(row.order) : null;
    },
    async findEarlierTwins(fingerprint, order) {
      // Same request, unpaid, made before this order within a session's hour.
      const hourBefore = order.createdAt.getTime() - 60 * 60_000;
      return [...rows.values()]
        .filter(
          (row) =>
            row.fingerprint === fingerprint &&
            row.order.orderId !== order.orderId &&
            row.order.paymentStatus === "pending" &&
            row.order.createdAt < order.createdAt &&
            row.order.createdAt.getTime() > hourBefore,
        )
        .map((row) => structuredClone(row.order));
    },
    async expireSession(sessionId) {
      calls.expire.push(sessionId);
      const session = [...stripe.values()].find(({ id }) => id === sessionId);
      if (session?.status === "open") session.status = "expired";
      return session ? { ...session } : null;
    },
    resultUrl: (order) =>
      `https://shop.test/checkout/result?order=${order.orderId}&token=t`,
    newOrderId: () => `ord_${++ids}`,
    now: () => clock,
  };

  return {
    deps,
    calls,
    stripe,
    /** The stored order for the test attempt. */
    order: (id = attemptId) => rows.get(id)?.order,
    orderCount: () => rows.size,
    later: (minutes: number) => {
      clock = new Date(Date.parse(createdAt) + minutes * 60_000);
    },
  };
}

const failWith = (message: string) => async () => {
  throw new Error(message);
};

// --- Request fingerprint -------------------------------------------------

test("the same request always gives the same SHA-256 fingerprint", () => {
  assert.match(fingerprintOf(), /^[0-9a-f]{64}$/);
  assert.equal(fingerprintOf(), fingerprintOf());
});

test("item order and stray spaces do not change the fingerprint", () => {
  assert.equal(fingerprintOf({ items: [leash, collar] }), fingerprintOf());
  assert.equal(
    fingerprintOf({
      contact: {
        firstName: " Anna ",
        lastName: "Nowak ",
        email: " ann@example.com",
        phone: "+48 500 600 700",
      },
    }),
    fingerprintOf(),
  );
});

test("a different quantity, email, pickup point or language changes it", () => {
  const base = fingerprintOf();
  assert.notEqual(
    fingerprintOf({ items: [collar, { ...leash, qty: 2 }] }),
    base,
  );
  assert.notEqual(
    fingerprintOf({
      contact: { ...request().contact, email: "bob@example.com" },
    }),
    base,
  );
  assert.notEqual(fingerprintOf({ pickupPointId: "KRA02M" }), base);
  assert.notEqual(fingerprintOf({ language: "en" }), base);
});

// --- A new attempt -------------------------------------------------------

test("a new attempt stores the order, opens one session and returns its URL", async () => {
  const w = world();
  const result = await startCheckout(request(), w.deps);

  assert.deepEqual(result, {
    ok: true,
    checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_ord_1",
    total: 28_299,
    resultUrl: "https://shop.test/checkout/result?order=ord_1&token=t",
  });
  assert.equal(w.orderCount(), 1);
  assert.equal(w.order()?.orderId, "ord_1");
  assert.equal(w.order()?.stripeSessionId, "cs_test_ord_1");
  assert.deepEqual(w.calls.open, ["ord_1"]);
});

test("the answer carries the URL, the total and the order's own result link, nothing internal", async () => {
  const result = await startCheckout(request(), world().deps);
  assert.deepEqual(Object.keys(result).sort(), [
    "checkoutUrl",
    "ok",
    "resultUrl",
    "total",
  ]);
});

test("a repeated attempt with an open session returns the same result link", async () => {
  const w = world();
  const first = await startCheckout(request(), w.deps);
  const retry = await startCheckout(request(), w.deps);
  assert.ok(first.ok && retry.ok);
  assert.equal(retry.resultUrl, first.resultUrl);
  assert.deepEqual(w.calls.open, ["ord_1"]);
});

test("the snapshot keeps the point InPost confirmed, with its type and address", async () => {
  const w = world();
  await startCheckout(request(), w.deps);

  assert.deepEqual(w.order()?.snapshot.pickupPoint, verifiedPoint);
  assert.equal(w.order()?.snapshot.createdAt, createdAt);
  assert.equal(w.order()?.snapshot.contact.email, "ann@example.com");
});

test("a request that does not parse never reaches InPost, Postgres or Stripe", async () => {
  const w = world();
  const result = await startCheckout(
    request({ contact: { ...request().contact, email: "not-an-email" } }),
    w.deps,
  );

  assert.equal(result.ok, false);
  assert.equal(result.ok || result.code, "invalid_input");
  assert.equal(w.calls.verify + w.calls.save + w.calls.open.length, 0);
});

test("a sold-out or unknown item keeps its own reason", async () => {
  const w = world();
  const result = await startCheckout(
    request({ items: [{ ...collar, colour: "purple" }] }),
    w.deps,
  );

  assert.equal(result.ok || result.code, "invalid_variant");
  assert.equal(w.calls.save, 0);
});

for (const code of ["pickup_unsupported", "pickup_unavailable"] as const) {
  test(`${code}: no order is stored and Stripe is not called`, async () => {
    const w = world();
    w.deps.verifyPickup = async () => ({ ok: false, code });
    const result = await startCheckout(request(), w.deps);

    assert.deepEqual(result, { ok: false, code });
    assert.equal(w.calls.save, 0);
    assert.equal(w.calls.open.length, 0);
  });
}

test("Postgres failing to store the order: storage_error, Stripe untouched", async (t) => {
  t.mock.method(console, "error", () => {});
  const w = world();
  w.deps.saveOrder = failWith("connection refused");
  const result = await startCheckout(request(), w.deps);

  assert.deepEqual(result, { ok: false, code: "storage_error" });
  assert.equal(w.calls.open.length, 0);
});

test("Postgres failing to look up the attempt: storage_error, nothing else runs", async (t) => {
  t.mock.method(console, "error", () => {});
  const w = world();
  w.deps.findAttempt = failWith("connection refused");
  const result = await startCheckout(request(), w.deps);

  assert.deepEqual(result, { ok: false, code: "storage_error" });
  assert.equal(w.calls.verify + w.calls.save + w.calls.open.length, 0);
});

test("Stripe unavailable: the stored order stays and a retry opens the session", async (t) => {
  t.mock.method(console, "error", () => {});
  const w = world();
  const realOpen = w.deps.openSession;
  w.deps.openSession = async () => ({ ok: false, code: "stripe_unavailable" });
  assert.deepEqual(await startCheckout(request(), w.deps), {
    ok: false,
    code: "stripe_unavailable",
  });
  assert.equal(w.order()?.paymentStatus, "pending");

  w.deps.openSession = realOpen;
  const retry = await startCheckout(request(), w.deps);
  assert.equal(retry.ok, true);
  assert.equal(w.orderCount(), 1);
});

// --- Repeats of the same attempt ----------------------------------------

test("a double click: two concurrent requests make one order and one session", async () => {
  const w = world();
  const [first, second] = await Promise.all([
    startCheckout(request(), w.deps),
    startCheckout(request(), w.deps),
  ]);

  assert.deepEqual(first, second);
  assert.equal(first.ok, true);
  assert.equal(w.orderCount(), 1);
  assert.equal(w.stripe.size, 1);
  assert.deepEqual(new Set(w.calls.open), new Set(["ord_1"]));
});

test("a repeat with an open session returns its URL without InPost or a new session", async () => {
  const w = world();
  const first = await startCheckout(request(), w.deps);
  w.later(10);
  const repeat = await startCheckout(request(), w.deps);

  assert.deepEqual(repeat, first);
  assert.equal(w.calls.verify, 1);
  assert.deepEqual(w.calls.open, ["ord_1"]);
  assert.deepEqual(w.calls.read, ["cs_test_ord_1"]);
});

test("a repeat still works when the pickup point has closed since", async () => {
  const w = world();
  const first = await startCheckout(request(), w.deps);
  w.deps.verifyPickup = async () => ({ ok: false, code: "pickup_unsupported" });

  assert.deepEqual(await startCheckout(request(), w.deps), first);
});

test("the session id failed to save: a repeat restores the link to the same session", async (t) => {
  t.mock.method(console, "error", () => {});
  const w = world();
  const realAttach = w.deps.attachSession;
  w.deps.attachSession = failWith("connection reset");
  assert.deepEqual(await startCheckout(request(), w.deps), {
    ok: false,
    code: "storage_error",
  });
  assert.equal(w.order()?.stripeSessionId, null);

  w.deps.attachSession = realAttach;
  w.later(5);
  const retry = await startCheckout(request(), w.deps);

  assert.equal(
    retry.ok && retry.checkoutUrl,
    "https://checkout.stripe.com/c/pay/cs_test_ord_1",
  );
  assert.equal(w.order()?.stripeSessionId, "cs_test_ord_1");
  assert.equal(w.stripe.size, 1);
});

test("a changed cart under the same attemptId is a conflict and reveals nothing", async () => {
  const w = world();
  await startCheckout(request(), w.deps);
  const changed = await startCheckout(
    request({ items: [collar, { ...leash, qty: 2 }] }),
    w.deps,
  );

  assert.deepEqual(changed, { ok: false, code: "attempt_conflict" });
  assert.deepEqual(w.calls.open, ["ord_1"]);
});

test("two different requests racing with one attemptId: one order, one conflict", async () => {
  const w = world();
  const results = await Promise.all([
    startCheckout(request(), w.deps),
    startCheckout(request({ language: "en" }), w.deps),
  ]);

  assert.equal(w.orderCount(), 1);
  assert.deepEqual(
    results.map((result) => result.ok || result.code).sort(),
    [true, "attempt_conflict"].sort(),
  );
});

test("a new attemptId with the same cart is a new order", async () => {
  const w = world();
  await startCheckout(request(), w.deps);
  const otherId = "0b8f5f8e-3c0a-4d55-9d1b-2f6f0f7e9a11";
  w.later(2);
  const second = await startCheckout(request({ attemptId: otherId }), w.deps);

  assert.equal(second.ok, true);
  assert.equal(w.orderCount(), 2);
  assert.equal(w.order(otherId)?.orderId, "ord_2");
});

// --- Orders that moved on -----------------------------------------------

test("a paid order answers already_paid and opens nothing", async () => {
  const w = world();
  await startCheckout(request(), w.deps);
  w.order()!.paymentStatus = "paid";
  const result = await startCheckout(request(), w.deps);

  assert.deepEqual(result, {
    ok: false,
    code: "already_paid",
    resultUrl: "https://shop.test/checkout/result?order=ord_1&token=t",
  });
  assert.deepEqual(w.calls.open, ["ord_1"]);
  assert.equal(w.calls.read.length, 0);
});

for (const status of ["expired", "failed"] as const) {
  test(`a ${status} order is closed: the shopper needs a new attempt`, async () => {
    const w = world();
    await startCheckout(request(), w.deps);
    w.order()!.paymentStatus = status;

    assert.deepEqual(await startCheckout(request(), w.deps), {
      ok: false,
      code: "attempt_closed",
    });
  });
}

test("a session paid before the webhook arrived is not offered again", async () => {
  const w = world();
  await startCheckout(request(), w.deps);
  w.stripe.get("ord_1")!.status = "complete";
  const result = await startCheckout(request(), w.deps);

  assert.deepEqual(result, {
    ok: false,
    code: "already_paid",
    resultUrl: "https://shop.test/checkout/result?order=ord_1&token=t",
  });
});

test("a session Stripe has expired closes the order", async () => {
  const w = world();
  await startCheckout(request(), w.deps);
  w.stripe.get("ord_1")!.status = "expired";
  w.later(61);

  assert.deepEqual(await startCheckout(request(), w.deps), {
    ok: false,
    code: "attempt_closed",
  });
  assert.equal(w.order()?.paymentStatus, "expired");
});

test("Stripe unreachable while reading the session: stripe_unavailable", async (t) => {
  t.mock.method(console, "error", () => {});
  const w = world();
  await startCheckout(request(), w.deps);
  w.deps.readSession = failWith("socket hang up");

  assert.deepEqual(await startCheckout(request(), w.deps), {
    ok: false,
    code: "stripe_unavailable",
  });
});

test("an order that stopped waiting for payment gets no URL", async () => {
  const w = world();
  w.deps.attachSession = async () => false;
  const result = await startCheckout(request(), w.deps);

  assert.equal(result.ok, false);
  assert.ok(!("checkoutUrl" in result));
});

// --- Late repeats --------------------------------------------------------

test("late repeat, session was created but its id was lost: found and attached", async (t) => {
  t.mock.method(console, "error", () => {});
  const w = world();
  const realAttach = w.deps.attachSession;
  w.deps.attachSession = failWith("connection reset");
  await startCheckout(request(), w.deps);

  // Postgres is back, but it is too late to ask Stripe for the session again.
  w.deps.attachSession = realAttach;
  w.later(45);
  const result = await startCheckout(request(), w.deps);

  assert.equal(
    result.ok && result.checkoutUrl,
    "https://checkout.stripe.com/c/pay/cs_test_ord_1",
  );
  assert.deepEqual(w.calls.find, ["ord_1"]);
  assert.equal(w.order()?.stripeSessionId, "cs_test_ord_1");
  assert.equal(w.stripe.size, 1);
});

test("late repeat, Stripe never made a session: the order is closed", async (t) => {
  t.mock.method(console, "error", () => {});
  const w = world();
  const realOpen = w.deps.openSession;
  w.deps.openSession = async () => ({ ok: false, code: "stripe_unavailable" });
  await startCheckout(request(), w.deps);
  w.deps.openSession = realOpen;
  w.later(45);

  assert.deepEqual(await startCheckout(request(), w.deps), {
    ok: false,
    code: "attempt_closed",
  });
  assert.deepEqual(w.calls.find, ["ord_1"]);
  assert.equal(w.order()?.paymentStatus, "expired");
  assert.equal(w.stripe.size, 0);
});

// --- A new attempt replacing an unpaid one -------------------------------

const newAttemptId = "0b8f5f8e-3c0a-4d55-9d1b-2f6f0f7e9a11";
const changedCart = (overrides: Record<string, unknown> = {}) =>
  request({
    attemptId: newAttemptId,
    replacesAttemptId: attemptId,
    items: [collar, { ...leash, qty: 2 }],
    ...overrides,
  });

test("a new attempt closes the open session of the attempt it replaces", async () => {
  const w = world();
  await startCheckout(request(), w.deps);
  w.later(5);
  const result = await startCheckout(changedCart(), w.deps);

  assert.equal(result.ok, true);
  assert.deepEqual(w.calls.expire, ["cs_test_ord_1"]);
  assert.equal(w.stripe.get("ord_1")?.status, "expired");
  assert.equal(w.order()?.paymentStatus, "expired");
  assert.equal(w.order(newAttemptId)?.paymentStatus, "pending");
});

test("a replaced attempt that never got a session is closed too", async (t) => {
  t.mock.method(console, "error", () => {});
  const w = world();
  const realOpen = w.deps.openSession;
  w.deps.openSession = async () => ({ ok: false, code: "stripe_unavailable" });
  await startCheckout(request(), w.deps);
  w.deps.openSession = realOpen;

  assert.equal((await startCheckout(changedCart(), w.deps)).ok, true);
  assert.equal(w.order()?.paymentStatus, "expired");
  assert.equal(w.calls.expire.length, 0);
});

test("a paid replaced attempt is left alone: the shopper may be buying more", async () => {
  const w = world();
  await startCheckout(request(), w.deps);
  w.order()!.paymentStatus = "paid";

  assert.equal((await startCheckout(changedCart(), w.deps)).ok, true);
  assert.equal(w.order()?.paymentStatus, "paid");
  assert.equal(w.calls.expire.length, 0);
});

test("a replaced session paid before its webhook keeps its order open", async () => {
  const w = world();
  await startCheckout(request(), w.deps);
  w.stripe.get("ord_1")!.status = "complete";

  assert.equal((await startCheckout(changedCart(), w.deps)).ok, true);
  assert.equal(w.order()?.paymentStatus, "pending");
  assert.equal(w.stripe.get("ord_1")?.status, "complete");
});

test("a failure closing the replaced attempt does not stop the new checkout", async (t) => {
  const errors = t.mock.method(console, "error", () => {});
  const w = world();
  await startCheckout(request(), w.deps);
  w.deps.expireSession = failWith("socket hang up");

  assert.equal((await startCheckout(changedCart(), w.deps)).ok, true);
  assert.equal(w.order()?.paymentStatus, "pending");
  assert.ok(errors.mock.callCount() > 0);
});

test("a new request that fails leaves the replaced attempt payable", async () => {
  const w = world();
  await startCheckout(request(), w.deps);
  w.deps.verifyPickup = async () => ({ ok: false, code: "pickup_unsupported" });

  assert.deepEqual(await startCheckout(changedCart(), w.deps), {
    ok: false,
    code: "pickup_unsupported",
  });
  assert.equal(w.stripe.get("ord_1")?.status, "open");
  assert.equal(w.order()?.paymentStatus, "pending");
});

test("an unknown replaced attempt is ignored", async () => {
  const w = world();
  const result = await startCheckout(
    changedCart({ replacesAttemptId: "5d0e7c1a-9b2f-4e3d-8c4b-1a2b3c4d5e6f" }),
    w.deps,
  );

  assert.equal(result.ok, true);
  assert.equal(w.calls.expire.length, 0);
});

// --- The same purchase started in another tab ----------------------------

// Each tab keeps its own attemptId (sessionStorage), so the same cart sent
// from two tabs makes two orders; only the newer one stays payable.
const otherTab = (overrides: Record<string, unknown> = {}) =>
  request({ attemptId: newAttemptId, ...overrides });

test("the same purchase from another tab closes the earlier tab's session", async () => {
  const w = world();
  await startCheckout(request(), w.deps);
  w.later(3);
  const result = await startCheckout(otherTab(), w.deps);

  assert.equal(result.ok, true);
  assert.deepEqual(w.calls.expire, ["cs_test_ord_1"]);
  assert.equal(w.stripe.get("ord_1")?.status, "expired");
  assert.equal(w.order()?.paymentStatus, "expired");
  assert.equal(w.order(newAttemptId)?.paymentStatus, "pending");
});

test("an earlier tab already paid is left alone", async () => {
  const w = world();
  await startCheckout(request(), w.deps);
  w.stripe.get("ord_1")!.status = "complete";
  w.later(3);

  assert.equal((await startCheckout(otherTab(), w.deps)).ok, true);
  assert.equal(w.order()?.paymentStatus, "pending");
  assert.equal(w.stripe.get("ord_1")?.status, "complete");
});

test("an earlier attempt of a different purchase stays payable", async () => {
  const w = world();
  await startCheckout(request(), w.deps);
  w.later(3);
  const result = await startCheckout(
    otherTab({ items: [collar, { ...leash, qty: 2 }] }),
    w.deps,
  );

  assert.equal(result.ok, true);
  assert.equal(w.calls.expire.length, 0);
  assert.equal(w.stripe.get("ord_1")?.status, "open");
});

test("an earlier tab past its session's hour is left to reconciliation", async () => {
  const w = world();
  await startCheckout(request(), w.deps);
  w.later(61);

  assert.equal((await startCheckout(otherTab(), w.deps)).ok, true);
  assert.equal(w.calls.expire.length, 0);
});

test("an attempt that is both replaced and a twin is closed once", async () => {
  const w = world();
  await startCheckout(request(), w.deps);
  w.later(3);
  // A fresh attempt after attempt_closed: the same data, naming the old id.
  const result = await startCheckout(
    otherTab({ replacesAttemptId: attemptId }),
    w.deps,
  );

  assert.equal(result.ok, true);
  assert.deepEqual(w.calls.expire, ["cs_test_ord_1"]);
  assert.deepEqual(w.calls.close, ["ord_1"]);
});

test("a failure finding the other tabs does not stop the new checkout", async (t) => {
  const errors = t.mock.method(console, "error", () => {});
  const w = world();
  await startCheckout(request(), w.deps);
  w.deps.findEarlierTwins = failWith("connection terminated");
  w.later(3);

  assert.equal((await startCheckout(otherTab(), w.deps)).ok, true);
  assert.equal(w.order()?.paymentStatus, "pending");
  assert.ok(errors.mock.callCount() > 0);
});

const company = {
  nip: "123-456-32-18",
  name: "Psia Szkoła Anna Nowak",
  street: "ul. Leśna 12/4",
  postalCity: "05-500 Piaseczno",
};
const withCompany = (fields: Partial<typeof company> = {}) => ({
  contact: { ...request().contact, company: { ...company, ...fields } },
});

test("a purchase for oneself keeps the fingerprint it had before companies", () => {
  const before = {
    firstName: "Anna",
    lastName: "Nowak",
    email: "ann@example.com",
    phone: "+48500600700",
    language: "pl",
    pickupPointId: "KRA01A",
    items: [collar, leash]
      .map((item) => ({
        key: `${item.collection}/${item.kind}/${item.colour}/${item.size}`,
        qty: item.qty,
      }))
      .sort((a, b) => a.key.localeCompare(b.key)),
  };
  assert.equal(
    fingerprintOf(),
    createHash("sha256").update(JSON.stringify(before)).digest("hex"),
  );
});

test("the company is part of the request: another NIP or name is another request", () => {
  const base = fingerprintOf(withCompany());
  assert.notEqual(base, fingerprintOf());
  assert.notEqual(fingerprintOf(withCompany({ nip: "5213641211" })), base);
  assert.notEqual(fingerprintOf(withCompany({ name: "Inna firma" })), base);
  assert.notEqual(
    fingerprintOf(withCompany({ postalCity: "00-503 Warszawa" })),
    base,
  );
  // The same company typed differently is the same request.
  assert.equal(
    fingerprintOf(
      withCompany({ nip: "PL1234563218", postalCity: "05500 Piaseczno" }),
    ),
    base,
  );
});
