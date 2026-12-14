import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ATTEMPT_KEY,
  checkoutAction,
  clearAttempt,
  checkoutRequestKey,
  nextAttempt,
  readAttempt,
  saveAttempt,
  type CheckoutDraft,
} from "../../src/features/storefront/lib/checkout-attempt";

const collar = {
  id: "base/collar/khaki/S",
  collection: "base",
  kind: "collar",
  colour: "khaki",
  size: "S",
  qty: 1,
} as const;
const leash = {
  id: "base/leash/black/1.5",
  collection: "base",
  kind: "leash",
  colour: "black",
  size: "1.5",
  qty: 1,
} as const;

const draft = (overrides: Partial<CheckoutDraft> = {}): CheckoutDraft => ({
  items: [{ ...collar }, { ...leash }],
  contact: {
    firstName: "Anna",
    lastName: "Nowak",
    email: "anna@example.com",
    phone: "+48512345678",
  },
  pickupPointId: "WAW-DEMO",
  language: "pl",
  ...overrides,
});

const keyOf = (overrides: Partial<CheckoutDraft> = {}) =>
  checkoutRequestKey(draft(overrides));

/** A Storage in memory; `broken` throws like a blocked browser storage. */
const memoryStorage = (broken = false): Storage => {
  const data = new Map<string, string>();
  const guard = () => {
    if (broken) throw new Error("SecurityError");
  };
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    key: (index) => [...data.keys()][index] ?? null,
    getItem: (name) => {
      guard();
      return data.get(name) ?? null;
    },
    setItem: (name, value) => {
      guard();
      data.set(name, String(value));
    },
    removeItem: (name) => {
      data.delete(name);
    },
  };
};

const ids = (...values: string[]) => {
  const queue = [...values];
  return () => queue.shift() ?? "unexpected";
};

const context = { shownTotal: 28_299, origin: "https://1dnt.store" };
const act = (status: number, body: unknown) =>
  checkoutAction(status, body, context);
const stripeUrl = "https://checkout.stripe.com/c/pay/cs_test_123";

// --- Request key ---------------------------------------------------------

test("the same data gives the same key, whatever the line order", () => {
  assert.equal(keyOf(), keyOf());
  assert.equal(keyOf({ items: [{ ...leash }, { ...collar }] }), keyOf());
});

test("spaces around a name or email do not change the key", () => {
  assert.equal(
    keyOf({
      contact: {
        firstName: " Anna ",
        lastName: "Nowak ",
        email: " anna@example.com",
        phone: "+48512345678",
      },
    }),
    keyOf(),
  );
});

test("a different quantity, contact, point or language changes the key", () => {
  const base = keyOf();
  assert.notEqual(
    keyOf({ items: [{ ...collar }, { ...leash, qty: 2 }] }),
    base,
  );
  assert.notEqual(keyOf({ items: [{ ...collar }] }), base);
  assert.notEqual(
    keyOf({ contact: { ...draft().contact, email: "other@example.com" } }),
    base,
  );
  assert.notEqual(
    keyOf({ contact: { ...draft().contact, phone: "+48512345679" } }),
    base,
  );
  assert.notEqual(keyOf({ pickupPointId: "KRK-DEMO" }), base);
  assert.notEqual(keyOf({ language: "en" }), base);
});

// --- Next attempt --------------------------------------------------------

test("a first submit gets a new id and replaces nothing", () => {
  assert.deepEqual(nextAttempt(null, "k1", ids("a1")), { attemptId: "a1" });
});

test("the same data reuses the saved id: double click, timeout, return from Stripe", () => {
  const saved = { attemptId: "a1", key: "k1" };
  assert.deepEqual(nextAttempt(saved, "k1", ids("a2")), { attemptId: "a1" });
});

test("changed data gets a new id that replaces the saved attempt", () => {
  const saved = { attemptId: "a1", key: "k1" };
  assert.deepEqual(nextAttempt(saved, "k2", ids("a2")), {
    attemptId: "a2",
    replacesAttemptId: "a1",
  });
});

test("a fresh attempt gets a new id even for the same data", () => {
  const saved = { attemptId: "a1", key: "k1" };
  assert.deepEqual(nextAttempt(saved, "k1", ids("a2"), { fresh: true }), {
    attemptId: "a2",
    replacesAttemptId: "a1",
  });
});

// --- Storage -------------------------------------------------------------

test("a saved attempt is read back", () => {
  const storage = memoryStorage();
  saveAttempt(storage, { attemptId: "a1", key: "k1" });
  assert.deepEqual(readAttempt(storage), { attemptId: "a1", key: "k1" });
  assert.ok(storage.getItem(ATTEMPT_KEY));
});

test("the order opened for an attempt is read back with it", () => {
  const storage = memoryStorage();
  saveAttempt(storage, { attemptId: "a1", key: "k1", orderId: "ord_1" });
  const saved = readAttempt(storage);
  assert.deepEqual(saved, { attemptId: "a1", key: "k1", orderId: "ord_1" });
  // Knowing the order changes nothing about reusing the attempt.
  assert.deepEqual(nextAttempt(saved, "k1", ids("a2")), { attemptId: "a1" });
});

test("an order id that is not text is left out", () => {
  const storage = memoryStorage();
  storage.setItem(
    ATTEMPT_KEY,
    JSON.stringify({ attemptId: "a1", key: "k1", orderId: 7 }),
  );
  assert.deepEqual(readAttempt(storage), { attemptId: "a1", key: "k1" });
});

test("nothing saved, broken JSON or a wrong shape reads as no attempt", () => {
  const storage = memoryStorage();
  assert.equal(readAttempt(storage), null);
  for (const raw of [
    "{",
    "null",
    '"a1"',
    '{"attemptId":"a1"}',
    '{"attemptId":1,"key":"k"}',
  ]) {
    storage.setItem(ATTEMPT_KEY, raw);
    assert.equal(readAttempt(storage), null, raw);
  }
});

test("a cleared attempt is gone, so the next submit starts a new one", () => {
  const storage = memoryStorage();
  saveAttempt(storage, { attemptId: "a1", key: "k1" });
  clearAttempt(storage);
  assert.equal(readAttempt(storage), null);
  assert.deepEqual(nextAttempt(readAttempt(storage), "k1", ids("a2")), {
    attemptId: "a2",
  });
});

test("a blocked storage neither throws on read nor on save", () => {
  const storage = memoryStorage(true);
  assert.equal(readAttempt(storage), null);
  assert.doesNotThrow(() =>
    saveAttempt(storage, { attemptId: "a1", key: "k1" }),
  );
});

// --- Server answer -------------------------------------------------------

test("the confirmed total opens Stripe", () => {
  assert.deepEqual(
    act(200, { ok: true, checkoutUrl: stripeUrl, total: 28_299 }),
    { type: "pay", url: stripeUrl },
  );
});

test("a different total asks the shopper before Stripe", () => {
  assert.deepEqual(
    act(200, { ok: true, checkoutUrl: stripeUrl, total: 30_000 }),
    { type: "confirm_total", url: stripeUrl, total: 30_000 },
  );
});

test("the order's result link on this site comes with the payment", () => {
  const resultUrl =
    "https://1dnt.store/checkout/result?order=ord_1&expires=1799999999&token=t";
  const resultLink = { order: "ord_1", expires: "1799999999", token: "t" };
  assert.deepEqual(
    act(200, { ok: true, checkoutUrl: stripeUrl, total: 28_299, resultUrl }),
    { type: "pay", url: stripeUrl, resultLink },
  );
  assert.deepEqual(
    act(200, { ok: true, checkoutUrl: stripeUrl, total: 30_000, resultUrl }),
    { type: "confirm_total", url: stripeUrl, total: 30_000, resultLink },
  );
});

test("a foreign result link is dropped, and the payment still opens", () => {
  for (const resultUrl of [
    "https://evil.example/checkout/result?order=o&expires=1&token=t",
    "not a url",
    42,
  ]) {
    assert.deepEqual(
      act(200, { ok: true, checkoutUrl: stripeUrl, total: 28_299, resultUrl }),
      { type: "pay", url: stripeUrl },
    );
  }
});

test("a success that does not lead to Stripe Checkout is an error", () => {
  for (const checkoutUrl of [
    "https://evil.example/pay",
    "https://checkout.stripe.com.evil.example/",
    "javascript:alert(1)",
    undefined,
  ]) {
    assert.deepEqual(act(200, { ok: true, checkoutUrl, total: 28_299 }), {
      type: "error",
    });
  }
  assert.deepEqual(act(200, { ok: true, checkoutUrl: stripeUrl }), {
    type: "error",
  });
});

test("already paid goes to the result page on this site", () => {
  const resultUrl = "https://1dnt.store/checkout/result?order=ord_1&token=t";
  assert.deepEqual(act(409, { ok: false, code: "already_paid", resultUrl }), {
    type: "result",
    url: resultUrl,
  });
});

test("already paid with a foreign or broken link is an error", () => {
  for (const resultUrl of [
    "https://evil.example/result",
    "not a url",
    undefined,
  ]) {
    assert.deepEqual(act(409, { ok: false, code: "already_paid", resultUrl }), {
      type: "error",
    });
  }
});

test("a closed or conflicting attempt starts a new one", () => {
  assert.deepEqual(act(409, { ok: false, code: "attempt_closed" }), {
    type: "new_attempt",
  });
  assert.deepEqual(act(409, { ok: false, code: "attempt_conflict" }), {
    type: "new_attempt",
  });
});

test("cart and stock answers ask to fix the cart", () => {
  for (const code of [
    "invalid_cart",
    "invalid_variant",
    "invalid_quantity",
    "out_of_stock",
    "quantity_limit",
  ]) {
    assert.deepEqual(act(409, { ok: false, code }), { type: "fix_cart" }, code);
  }
});

test("an unsupported point opens the point choice", () => {
  assert.deepEqual(act(422, { ok: false, code: "pickup_unsupported" }), {
    type: "choose_pickup",
  });
});

test("temporary failures are retried with the same attempt", () => {
  for (const code of [
    "pickup_unavailable",
    "storage_error",
    "stripe_unavailable",
    "rate_limit_unavailable",
  ]) {
    assert.deepEqual(act(503, { ok: false, code }), { type: "retry" }, code);
  }
});

test("too many requests asks to wait", () => {
  assert.deepEqual(act(429, { ok: false, code: "rate_limited" }), {
    type: "rate_limited",
  });
});

test("a field error points at that form control", () => {
  const cases = {
    "contact.firstName": "firstName",
    "contact.lastName": "lastName",
    "contact.email": "email",
    "contact.phone": "phone",
    "contact.company.nip": "nip",
    termsAccepted: "terms",
  } as const;
  for (const [field, control] of Object.entries(cases)) {
    assert.deepEqual(act(400, { ok: false, code: "invalid_input", field }), {
      type: "field",
      field: control,
    });
  }
});

test("invalid point or items lead to the point choice or the cart", () => {
  assert.deepEqual(
    act(400, { ok: false, code: "invalid_input", field: "pickupPointId" }),
    { type: "choose_pickup" },
  );
  assert.deepEqual(
    act(400, { ok: false, code: "invalid_input", field: "items" }),
    { type: "fix_cart" },
  );
});

test("an invalid input without a known field is an error", () => {
  assert.deepEqual(act(400, { ok: false, code: "invalid_input" }), {
    type: "error",
  });
  assert.deepEqual(
    act(400, { ok: false, code: "invalid_input", field: "attemptId" }),
    { type: "error" },
  );
});

test("our own mistakes and unknown codes are errors", () => {
  for (const code of [
    "stripe_rejected",
    "amount_mismatch",
    "internal_error",
    "brand_new",
  ]) {
    assert.deepEqual(act(500, { ok: false, code }), { type: "error" }, code);
  }
});

test("an answer that is not JSON: 5xx is retried, anything else is an error", () => {
  assert.deepEqual(act(504, null), { type: "retry" });
  assert.deepEqual(act(502, "Bad gateway"), { type: "retry" });
  assert.deepEqual(act(404, null), { type: "error" });
  assert.deepEqual(act(200, null), { type: "error" });
});

const company = { nip: "1234563218" };
const withCompany = (fields: Partial<typeof company> = {}) =>
  keyOf({
    contact: { ...draft().contact, company: { ...company, ...fields } },
  });

test("a purchase for oneself keeps the key it had before companies", () => {
  assert.equal(
    keyOf(),
    JSON.stringify({
      items: [
        { id: "base/collar/khaki/S", qty: 1 },
        { id: "base/leash/black/1.5", qty: 1 },
      ],
      firstName: "Anna",
      lastName: "Nowak",
      email: "anna@example.com",
      phone: "+48512345678",
      pickupPointId: "WAW-DEMO",
      language: "pl",
    }),
  );
});

test("buying as a company, or for another company, changes the key", () => {
  const base = withCompany();
  assert.notEqual(base, keyOf());
  assert.notEqual(withCompany({ nip: "5213641211" }), base);
});
