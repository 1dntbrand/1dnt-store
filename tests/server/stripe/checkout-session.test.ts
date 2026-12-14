import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import Stripe from "stripe";
import { parseCheckoutInput } from "../../../src/server/orders/checkout-input";
import { buildOrderSnapshot } from "../../../src/server/orders/order-snapshot";
import type { StoredOrder } from "../../../src/server/orders/order-store";
import {
  RESULT_LINK_TTL_SECONDS,
  resultLink,
  signResultToken,
} from "../../../src/server/orders/result-token";
import {
  SESSION_TTL_SECONDS,
  buildCheckoutParams,
  assetsOrigin,
  buildLineItems,
  couponIdempotencyKey,
  setDiscountAmount,
  type CouponCreator,
  checkoutIdempotencyKey,
  createCheckoutSession,
  shippingName,
  toPaymentSession,
  type CheckoutParams,
  type SessionCreator,
} from "../../../src/server/integrations/stripe";

const secret = "result-token-test-secret";
const createdAt = "2026-11-18T12:00:00.000Z";
const createdAtSeconds = Date.parse(createdAt) / 1000;
const urls = {
  success: "https://shop.test/checkout/result?order=ord_1",
  cancel: "https://shop.test/?checkout=cancelled",
};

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

function storedOrder(
  items: unknown[],
  {
    language = "pl",
    orderId = "ord_1",
    company,
  }: { language?: string; orderId?: string; company?: object } = {},
): StoredOrder {
  const parsed = parseCheckoutInput({
    attemptId: "72d9de90-b0da-4db1-b26a-cc9ae987c450",
    contact: {
      firstName: "Anna",
      lastName: "Nowak",
      email: "ann@example.com",
      phone: "+48500600700",
      ...(company ? { company } : {}),
    },
    language,
    pickupPointId: "WAW-DEMO",
    termsAccepted: true,
    items,
  });
  assert.ok(parsed.ok);
  const snapshot = buildOrderSnapshot({
    checkout: parsed.value,
    pickupPoint: {
      id: "WAW-DEMO",
      country: "PL",
      type: "parcel_locker",
      address: "Adres testowy",
    },
    orderId,
    createdAt,
  });
  return {
    orderId,
    attemptId: snapshot.attemptId,
    snapshot,
    amountTotal: snapshot.total,
    paymentStatus: "pending",
    amountRefunded: 0,
    stripeSessionId: null,
    stripePaymentIntentId: null,
    paidAt: null,
    createdAt: new Date(createdAt),
    updatedAt: new Date(createdAt),
  };
}

const minutesAfterCreation = (minutes: number) =>
  new Date(Date.parse(createdAt) + minutes * 60_000);

function paramsOf(order: StoredOrder, minutes = 1): CheckoutParams {
  const result = buildCheckoutParams(
    order,
    urls,
    minutesAfterCreation(minutes),
  );
  assert.ok(result.ok, JSON.stringify(result));
  return result.params;
}

const lineSummary = (lines: CheckoutParams["line_items"]) =>
  (lines ?? []).map((line) => ({
    name: line.price_data?.product_data?.name,
    currency: line.price_data?.currency,
    unitAmount: line.price_data?.unit_amount,
    quantity: line.quantity,
  }));

const linesTotal = (lines: CheckoutParams["line_items"]) =>
  (lines ?? []).reduce(
    (sum, line) =>
      sum + (line.price_data?.unit_amount ?? 0) * (line.quantity ?? 0),
    0,
  );

function fakeCreator(reply: () => Promise<{ id: string; url: string | null }>) {
  const calls: { params: CheckoutParams; idempotencyKey: string }[] = [];
  const create: SessionCreator = async (params, { idempotencyKey }) => {
    calls.push({ params, idempotencyKey });
    return reply();
  };
  return { create, calls };
}

// --- Result link ---------------------------------------------------------

test("the result token is a stable base64url HMAC over order and expiry", () => {
  const token = signResultToken("ord_1", 1_800_000_000, secret);

  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(token, signResultToken("ord_1", 1_800_000_000, secret));
  assert.notEqual(token, signResultToken("ord_2", 1_800_000_000, secret));
  assert.notEqual(token, signResultToken("ord_1", 1_800_000_001, secret));
  assert.notEqual(token, signResultToken("ord_1", 1_800_000_000, "other"));
});

test("the result link carries the order, a 30-day expiry and its token", () => {
  const order = { orderId: "ord_1", createdAt: new Date(createdAt) };
  const link = new URL(resultLink(order, "https://shop.test", secret));
  const expires = createdAtSeconds + RESULT_LINK_TTL_SECONDS;

  assert.equal(link.origin, "https://shop.test");
  assert.equal(link.pathname, "/checkout/result");
  assert.equal(link.searchParams.get("order"), "ord_1");
  assert.equal(link.searchParams.get("expires"), String(expires));
  assert.equal(
    link.searchParams.get("token"),
    signResultToken("ord_1", expires, secret),
  );
  // A trailing slash in APP_URL does not change the link.
  assert.equal(
    resultLink(order, "https://shop.test/", secret),
    link.toString(),
  );
});

// --- Line items ----------------------------------------------------------

test("one line per product at its full price, as the bag lists it", () => {
  const order = storedOrder([collar, { ...leash, qty: 2 }]);
  const lines = buildLineItems(order.snapshot);

  assert.deepEqual(lineSummary(lines), [
    {
      name: "Obroża Base BioThane®",
      currency: "pln",
      unitAmount: 15_000,
      quantity: 1,
    },
    {
      name: "Smycz Base BioThane®",
      currency: "pln",
      unitAmount: 13_000,
      quantity: 2,
    },
  ]);
  assert.equal(linesTotal(lines), 41_000);
});

test("the set discount is one amount: full prices minus what units cost", () => {
  // Collar + leash make a set (−5% on both); the second leash is full price.
  const order = storedOrder([collar, { ...leash, qty: 2 }]);
  assert.equal(setDiscountAmount(order.snapshot), 750 + 650);
  assert.equal(setDiscountAmount(storedOrder([leash]).snapshot), 0);
  // Lines minus the discount plus shipping is the stored total.
  assert.equal(
    linesTotal(buildLineItems(order.snapshot)) -
      setDiscountAmount(order.snapshot) +
      order.snapshot.shippingAmount,
    order.amountTotal,
  );
});

test("names come from the snapshot in the shopper's language", () => {
  const order = storedOrder([leash], { language: "ru" });
  assert.equal(
    lineSummary(buildLineItems(order.snapshot))[0].name,
    "Поводок Base BioThane®",
  );
});

test("each line names its colour and size, as the bag does", () => {
  const descriptions = (items: unknown[], language = "pl") =>
    buildLineItems(storedOrder(items, { language }).snapshot).map(
      (line) => line.price_data?.product_data?.description,
    );

  assert.deepEqual(descriptions([collar, { ...leash, qty: 2 }]), [
    "Military Olive · S",
    "Onyx Black · 1,5 m",
  ]);
  assert.deepEqual(descriptions([leash], "ru"), ["Onyx Black · 1,5 м"]);
});

test("each line shows the product photo from a public https origin", () => {
  // The black 1.5 m leash has no photo yet: its line simply has none.
  const order = storedOrder([collar, { ...leash, size: "2.5" }, leash]);
  const images = (origin: string | null) =>
    buildLineItems(order.snapshot, origin).map(
      (line) => line.price_data?.product_data?.images,
    );

  const [collarPhoto, longLeashPhoto, noPhoto] = images("https://1dnt.eu");
  for (const list of [collarPhoto, longLeashPhoto]) {
    assert.equal(list?.length, 1);
    assert.match(
      list?.[0] ?? "",
      /^https:\/\/1dnt\.eu\/assets\/products\/\w+\.webp$/,
    );
  }
  assert.equal(noPhoto, undefined);
  // No origin: no photos at all.
  assert.deepEqual(images(null), [undefined, undefined, undefined]);
});

test("photos come only from a public https origin", (t) => {
  const restore = { ...process.env };
  t.after(() => {
    process.env = restore;
  });
  for (const [assets, app, expected] of [
    ["https://1dnt.eu", "https://dev.1dnt.eu", "https://1dnt.eu"],
    [undefined, "https://1dnt.eu", "https://1dnt.eu"],
    [undefined, "http://localhost:3000", null],
    ["", undefined, null],
  ] as const) {
    if (assets === undefined) delete process.env.PUBLIC_ASSETS_URL;
    else process.env.PUBLIC_ASSETS_URL = assets;
    if (app === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = app;
    assert.equal(assetsOrigin(), expected, `${assets} / ${app}`);
  }
});

// --- Checkout params -----------------------------------------------------

test("one leash: 13000 of goods plus 1699 InPost shipping makes 14699", () => {
  const order = storedOrder([leash]);
  const params = paramsOf(order);

  assert.equal(linesTotal(params.line_items), 13_000);
  assert.deepEqual(params.shipping_options, [
    {
      shipping_rate_data: {
        type: "fixed_amount",
        fixed_amount: { amount: 1_699, currency: "pln" },
        display_name: "InPost Paczkomat",
      },
    },
  ]);
  assert.equal(order.amountTotal, 14_699);
  assert.equal(params.discounts, undefined);
});

test("free shipping is still one InPost option, with amount 0", () => {
  const order = storedOrder([leash]);
  order.snapshot = {
    ...order.snapshot,
    shippingAmount: 0,
    total: order.snapshot.total - order.snapshot.shippingAmount,
  };
  order.amountTotal = order.snapshot.total;

  const option = paramsOf(order).shipping_options?.[0];
  assert.equal(option?.shipping_rate_data?.fixed_amount?.amount, 0);
  assert.equal(option?.shipping_rate_data?.display_name, "InPost Paczkomat");
});

test("the shipping name follows the InPost point type", () => {
  assert.equal(shippingName("parcel_locker"), "InPost Paczkomat");
  assert.equal(shippingName("parcel_locker_superpop"), "InPost Paczkomat");
  assert.equal(shippingName("pop"), "InPost PaczkoPunkt");
  assert.equal(shippingName(undefined), "InPost");
  assert.equal(shippingName("unknown"), "InPost");
});

// custom_text.submit is "" when cleared, an object when set.
const submitMessage = (params: CheckoutParams) => {
  const submit = params.custom_text?.submit;
  return submit ? submit.message : "";
};

test("the payment page shows the chosen point in the shopper's language", () => {
  const order = storedOrder([leash]);
  const message = submitMessage(paramsOf(order));
  const { id, address } = order.snapshot.pickupPoint;
  assert.ok(message.includes(id) && message.includes(address), message);

  order.snapshot = { ...order.snapshot, language: "ru" };
  assert.match(submitMessage(paramsOf(order)), /^Доставка/);
});

test("the session is a hosted payment tied to the order", () => {
  const params = paramsOf(storedOrder([leash]));

  assert.equal(params.mode, "payment");
  assert.equal(params.success_url, urls.success);
  assert.equal(params.cancel_url, urls.cancel);
  assert.equal(params.client_reference_id, "ord_1");
  assert.equal(params.metadata?.orderId, "ord_1");
  assert.equal(params.payment_intent_data?.metadata?.orderId, "ord_1");
  assert.equal(params.customer_email, "ann@example.com");
  // Payment methods come from the Dashboard settings.
  assert.equal("payment_method_types" in params, false);
});

test("the Checkout page speaks the shopper's language where Stripe can", () => {
  const locale = (language: string) =>
    paramsOf(storedOrder([leash], { language })).locale;

  assert.equal(locale("pl"), "pl");
  assert.equal(locale("en"), "en");
  assert.equal(locale("ru"), "ru");
  // Stripe Checkout has no Ukrainian.
  assert.ok(
    ["auto", "en"].includes(String(locale("uk"))),
    String(locale("uk")),
  );
});

test("the session expires one hour after the order was created", () => {
  const order = storedOrder([leash]);

  assert.equal(
    paramsOf(order, 0).expires_at,
    createdAtSeconds + SESSION_TTL_SECONDS,
  );
  assert.equal(
    paramsOf(order, 29).expires_at,
    createdAtSeconds + SESSION_TTL_SECONDS,
  );
  // Stripe needs at least 30 minutes left; a late retry cannot reuse it.
  assert.deepEqual(buildCheckoutParams(order, urls, minutesAfterCreation(31)), {
    ok: false,
    code: "attempt_expired",
  });
});

test("the same stored order gives the same request and key on a retry", () => {
  const order = storedOrder([collar, { ...leash, qty: 2 }]);
  const other = storedOrder([leash], { orderId: "ord_2" });

  assert.deepEqual(paramsOf(order, 1), paramsOf(order, 20));
  assert.equal(checkoutIdempotencyKey(order), checkoutIdempotencyKey(order));
  assert.notEqual(checkoutIdempotencyKey(order), checkoutIdempotencyKey(other));
  assert.ok(checkoutIdempotencyKey(order).length <= 255);
});

test("a total that does not add up never reaches Stripe", async () => {
  const tamperedSnapshot = storedOrder([leash]);
  tamperedSnapshot.snapshot = {
    ...tamperedSnapshot.snapshot,
    total: tamperedSnapshot.snapshot.total + 1,
  };
  const tamperedColumn = storedOrder([leash]);
  tamperedColumn.amountTotal += 1;

  for (const order of [tamperedSnapshot, tamperedColumn]) {
    assert.deepEqual(
      buildCheckoutParams(order, urls, minutesAfterCreation(1)),
      {
        ok: false,
        code: "amount_mismatch",
      },
    );
    const stripe = fakeCreator(async () => ({ id: "cs_x", url: "https://x" }));
    assert.deepEqual(
      await createCheckoutSession(order, {
        create: stripe.create,
        urls,
        now: minutesAfterCreation(1),
      }),
      { ok: false, code: "amount_mismatch" },
    );
    assert.equal(stripe.calls.length, 0);
  }
});

// --- Stripe call ---------------------------------------------------------

test("createCheckoutSession sends the params under the order's key", async () => {
  const order = storedOrder([leash]);
  const stripe = fakeCreator(async () => ({
    id: "cs_test_123",
    url: "https://checkout.stripe.com/c/pay/cs_test_123",
  }));

  const result = await createCheckoutSession(order, {
    create: stripe.create,
    urls,
    now: minutesAfterCreation(1),
  });

  assert.deepEqual(result, {
    ok: true,
    sessionId: "cs_test_123",
    url: "https://checkout.stripe.com/c/pay/cs_test_123",
  });
  assert.equal(stripe.calls.length, 1);
  assert.deepEqual(stripe.calls[0].params, paramsOf(order));
  assert.equal(stripe.calls[0].idempotencyKey, checkoutIdempotencyKey(order));
});

function fakeCoupons(reply: () => Promise<{ id: string }>) {
  const calls: { params: unknown; idempotencyKey: string }[] = [];
  const createCoupon: CouponCreator = async (params, { idempotencyKey }) => {
    calls.push({ params, idempotencyKey });
    return reply();
  };
  return { createCoupon, calls };
}

test("a set gets one discount line: a one-off coupon on the session", async () => {
  const order = storedOrder([collar, { ...leash, qty: 2 }], { language: "ru" });
  const stripe = fakeCreator(async () => ({
    id: "cs_test_1",
    url: "https://checkout.stripe.com/c/pay/cs_test_1",
  }));
  const coupons = fakeCoupons(async () => ({ id: "coupon_1" }));

  const result = await createCheckoutSession(order, {
    create: stripe.create,
    createCoupon: coupons.createCoupon,
    urls,
    now: minutesAfterCreation(1),
    imageOrigin: null,
  });

  assert.equal(result.ok, true);
  const expiresAt = createdAtSeconds + SESSION_TTL_SECONDS;
  assert.deepEqual(coupons.calls, [
    {
      params: {
        amount_off: 1_400,
        currency: "pln",
        duration: "once",
        name: "Скидки на комплекты",
        max_redemptions: 1,
        redeem_by: expiresAt + SESSION_TTL_SECONDS,
        metadata: { orderId: "ord_1" },
      },
      idempotencyKey: couponIdempotencyKey(order),
    },
  ]);
  assert.deepEqual(stripe.calls[0].params.discounts, [{ coupon: "coupon_1" }]);
  assert.deepEqual(
    { ...stripe.calls[0].params, discounts: undefined },
    { ...paramsOf(order), discounts: undefined },
  );
});

test("a retry asks for the same coupon under the same key", async () => {
  const order = storedOrder([collar, leash]);
  const coupons = fakeCoupons(async () => ({ id: "coupon_1" }));
  for (const minutes of [1, 20]) {
    await createCheckoutSession(order, {
      create: fakeCreator(async () => ({ id: "cs_1", url: "https://x" }))
        .create,
      createCoupon: coupons.createCoupon,
      urls,
      now: minutesAfterCreation(minutes),
      imageOrigin: null,
    });
  }
  assert.equal(coupons.calls.length, 2);
  assert.deepEqual(coupons.calls[0], coupons.calls[1]);
  assert.notEqual(couponIdempotencyKey(order), checkoutIdempotencyKey(order));
});

test("an order without a set discount makes no coupon", async () => {
  const coupons = fakeCoupons(async () => ({ id: "coupon_1" }));
  const stripe = fakeCreator(async () => ({ id: "cs_1", url: "https://x" }));
  await createCheckoutSession(storedOrder([leash]), {
    create: stripe.create,
    createCoupon: coupons.createCoupon,
    urls,
    now: minutesAfterCreation(1),
    imageOrigin: null,
  });
  assert.equal(coupons.calls.length, 0);
  assert.equal(stripe.calls[0].params.discounts, undefined);
});

test("a coupon failure is a Stripe failure, and no session is opened", async (t) => {
  quietErrors(t);
  for (const [error, code] of [
    [
      new Stripe.errors.StripeConnectionError({ message: "down" }),
      "stripe_unavailable",
    ],
    [
      new Stripe.errors.StripeInvalidRequestError({ message: "bad" }),
      "stripe_rejected",
    ],
  ] as const) {
    const stripe = fakeCreator(async () => ({ id: "cs_1", url: "https://x" }));
    const result = await createCheckoutSession(storedOrder([collar, leash]), {
      create: stripe.create,
      createCoupon: fakeCoupons(async () => {
        throw error;
      }).createCoupon,
      urls,
      now: minutesAfterCreation(1),
      imageOrigin: null,
    });
    assert.deepEqual(result, { ok: false, code });
    assert.equal(stripe.calls.length, 0);
  }
});

test("a late retry is refused before calling Stripe", async () => {
  const stripe = fakeCreator(async () => ({ id: "cs_x", url: "https://x" }));
  assert.deepEqual(
    await createCheckoutSession(storedOrder([leash]), {
      create: stripe.create,
      urls,
      now: minutesAfterCreation(45),
    }),
    { ok: false, code: "attempt_expired" },
  );
  assert.equal(stripe.calls.length, 0);
});

function quietErrors(t: TestContext) {
  return t.mock.method(console, "error", () => {});
}

test("network, rate limit and Stripe outages can be retried; refusals cannot", async (t) => {
  quietErrors(t);
  const cases: [Error, string][] = [
    [
      new Stripe.errors.StripeConnectionError({ message: "socket hang up" }),
      "stripe_unavailable",
    ],
    [
      new Stripe.errors.StripeRateLimitError({ message: "too many" }),
      "stripe_unavailable",
    ],
    [
      new Stripe.errors.StripeAPIError({ message: "outage" }),
      "stripe_unavailable",
    ],
    [
      new Stripe.errors.StripeInvalidRequestError({ message: "bad param" }),
      "stripe_rejected",
    ],
    [
      new Stripe.errors.StripeAuthenticationError({ message: "bad key" }),
      "stripe_rejected",
    ],
    [
      new Stripe.errors.StripeIdempotencyError({ message: "other params" }),
      "stripe_rejected",
    ],
  ];

  for (const [error, code] of cases) {
    const stripe = fakeCreator(async () => {
      throw error;
    });
    assert.deepEqual(
      await createCheckoutSession(storedOrder([leash]), {
        create: stripe.create,
        urls,
        now: minutesAfterCreation(1),
      }),
      { ok: false, code },
      error.constructor.name,
    );
  }
});

test("an error that is not from Stripe still ends in a result, not a throw", async (t) => {
  quietErrors(t);
  const stripe = fakeCreator(async () => {
    throw new TypeError("unexpected");
  });
  const result = await createCheckoutSession(storedOrder([leash]), {
    create: stripe.create,
    urls,
    now: minutesAfterCreation(1),
  });
  assert.equal(result.ok, false);
});

test("the error log names the order but not the shopper", async (t) => {
  const errors = quietErrors(t);
  const stripe = fakeCreator(async () => {
    throw new Stripe.errors.StripeInvalidRequestError({ message: "bad param" });
  });
  await createCheckoutSession(storedOrder([leash]), {
    create: stripe.create,
    urls,
    now: minutesAfterCreation(1),
  });

  const logged = JSON.stringify(
    errors.mock.calls.map((call) => call.arguments),
  );
  assert.ok(logged.includes("ord_1"), logged);
  assert.ok(!logged.includes("ann@example.com"), logged);
});

test("a session without a URL is not a success", async (t) => {
  quietErrors(t);
  const stripe = fakeCreator(async () => ({ id: "cs_test_123", url: null }));
  const result = await createCheckoutSession(storedOrder([leash]), {
    create: stripe.create,
    urls,
    now: minutesAfterCreation(1),
  });
  assert.equal(result.ok, false);
});

// --- Payment session ----------------------------------------------------------

const stripeSession = (overrides: Record<string, unknown> = {}) =>
  ({
    id: "cs_test_1",
    client_reference_id: "ord_1",
    metadata: { orderId: "ord_1" },
    status: "complete",
    payment_status: "paid",
    amount_total: 28_299,
    currency: "pln",
    payment_intent: "pi_1",
    ...overrides,
  }) as unknown as Stripe.Checkout.Session;

test("a session reads as what confirmation checks", () => {
  assert.deepEqual(toPaymentSession(stripeSession()), {
    id: "cs_test_1",
    orderId: "ord_1",
    status: "complete",
    paymentStatus: "paid",
    amountTotal: 28_299,
    currency: "pln",
    paymentIntentId: "pi_1",
  });
});

test("the order id falls back to metadata; an expanded intent gives its id", () => {
  const read = toPaymentSession(
    stripeSession({
      client_reference_id: null,
      payment_intent: { id: "pi_2" },
    }),
  );
  assert.equal(read.orderId, "ord_1");
  assert.equal(read.paymentIntentId, "pi_2");
  assert.equal(
    toPaymentSession(stripeSession({ client_reference_id: null, metadata: {} }))
      .orderId,
    null,
  );
});

test("an unknown session or payment status throws instead of reading as unpaid", () => {
  assert.throws(() => toPaymentSession(stripeSession({ status: "new" })));
  assert.throws(() =>
    toPaymentSession(stripeSession({ payment_status: "pending" })),
  );
});

// --- Company for a VAT invoice -------------------------------------------

const company = {
  nip: "123-456-32-18",
  name: "Psia Szkoła Anna Nowak",
  street: "ul. Leśna 12/4",
  postalCity: "05-500 Piaseczno",
};

test("a private purchase tells Stripe only the order", () => {
  const params = paramsOf(storedOrder([leash]));
  assert.deepEqual(params.metadata, { orderId: "ord_1" });
  assert.deepEqual(params.payment_intent_data?.metadata, { orderId: "ord_1" });
});

test("a company purchase names the NIP and the company on the payment", () => {
  const params = paramsOf(storedOrder([leash], { company }));
  const expected = {
    orderId: "ord_1",
    invoiceNip: "1234563218",
    invoiceCompany: "Psia Szkoła Anna Nowak",
  };
  assert.deepEqual(params.metadata, expected);
  assert.deepEqual(params.payment_intent_data?.metadata, expected);
});

test("above the pay button a company buyer sees whom the invoice is for", () => {
  const order = storedOrder([leash], { company });
  const message = submitMessage(paramsOf(order));
  assert.ok(message.startsWith("Dostawa do punktu InPost WAW-DEMO"), message);
  assert.ok(
    message.endsWith("Faktura VAT na Psia Szkoła Anna Nowak, NIP 1234563218."),
    message,
  );

  const typed = storedOrder([leash], {
    company: { ...company, name: "Firma $& Syn" },
    language: "en",
  });
  assert.ok(
    submitMessage(paramsOf(typed)).endsWith(
      "VAT invoice for Firma $& Syn, NIP 1234563218.",
    ),
  );
  assert.ok(!submitMessage(paramsOf(storedOrder([leash]))).includes("VAT"));
});
