import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { parseCheckoutInput } from "../../../src/server/orders/checkout-input";
import { buildOrderSnapshot } from "../../../src/server/orders/order-snapshot";
import type { StoredOrder } from "../../../src/server/orders/order-store";
import {
  buildOrderSheetPayload,
  writeOrderRow,
} from "../../../src/server/integrations/sheets";

const signingSecret = "orders-sheets-test-secret";

function paidOrder(
  overrides: Partial<StoredOrder> = {},
  company?: object,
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
    // The customer checked out in Polish; the sheet must still be Russian.
    language: "pl",
    pickupPointId: "WAW-DEMO",
    termsAccepted: true,
    items: [
      {
        collection: "base",
        kind: "collar",
        colour: "khaki",
        size: "S",
        qty: 1,
      },
      {
        collection: "base",
        kind: "leash",
        colour: "black",
        size: "1.5",
        qty: 2,
      },
    ],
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
    orderId: "ord_demo_001",
    createdAt: "2026-11-18T12:00:00Z",
  });

  return {
    orderId: snapshot.orderId,
    attemptId: snapshot.attemptId,
    snapshot,
    amountTotal: snapshot.total,
    paymentStatus: "paid",
    amountRefunded: 0,
    stripeSessionId: "cs_test_demo",
    stripePaymentIntentId: "pi_test_demo",
    paidAt: new Date("2026-11-18T12:05:00Z"),
    createdAt: new Date("2026-11-18T12:00:00Z"),
    updatedAt: new Date("2026-11-18T12:05:00Z"),
    ...overrides,
  };
}

test("builds the sheet row in Russian with one item per line", () => {
  const order = paidOrder();
  const payload = buildOrderSheetPayload(order);

  assert.equal(payload.orderId, "ord_demo_001");
  assert.equal(payload.paidAt, "2026-11-18T12:05:00.000Z");
  assert.equal(payload.customerName, "Anna Nowak");
  assert.equal(payload.phone, "+48500600700");
  assert.equal(payload.email, "ann@example.com");
  assert.equal(payload.languageLabel, "Польский");
  assert.equal(payload.pickupPointLabel, "WAW-DEMO · Adres testowy");

  const lines = payload.itemsLabel.split("\n");
  assert.equal(lines.length, 2);
  assert.match(lines[0], / × 1$/);
  assert.match(lines[1], /1,5 м × 2$/);
  // Cyrillic only: no Polish titles leaked from the customer's language.
  for (const line of lines) {
    assert.match(line, /[а-яё]/i);
    assert.doesNotMatch(line, /[ąćęłńóśźż]/i);
  }
});

test("names the payment state in a word, the sums apart", () => {
  const order = paidOrder();

  assert.equal(buildOrderSheetPayload(order).paymentLabel, "Оплачено");
  assert.equal(
    buildOrderSheetPayload(
      paidOrder({ paymentStatus: "partially_refunded", amountRefunded: 5000 }),
    ).paymentLabel,
    "Частичный возврат",
  );
  assert.equal(
    buildOrderSheetPayload(
      paidOrder({
        paymentStatus: "refunded",
        amountRefunded: order.amountTotal,
      }),
    ).paymentLabel,
    "Возврат",
  );
});

test("sends the total and the refunded part in grosze for the sum columns", () => {
  const order = paidOrder();
  const total = order.amountTotal;
  const sums = (payload: ReturnType<typeof buildOrderSheetPayload>) => [
    payload.amountTotal,
    payload.amountRefunded,
  ];

  assert.deepEqual(sums(buildOrderSheetPayload(order)), [total, 0]);
  assert.deepEqual(
    sums(
      buildOrderSheetPayload(
        paidOrder({
          paymentStatus: "partially_refunded",
          amountRefunded: 5000,
        }),
      ),
    ),
    [total, 5000],
  );
  // A full refund keeps the order's total beside what came back.
  assert.deepEqual(
    sums(
      buildOrderSheetPayload(
        paidOrder({ paymentStatus: "refunded", amountRefunded: total }),
      ),
    ),
    [total, total],
  );
});

test("refuses to build a row for an order that was never paid", () => {
  for (const paymentStatus of ["pending", "expired", "failed"] as const) {
    assert.throws(
      () =>
        buildOrderSheetPayload(
          paidOrder({ paymentStatus, paidAt: new Date() }),
        ),
      /is not paid/,
    );
  }
  assert.throws(
    () => buildOrderSheetPayload(paidOrder({ paidAt: null })),
    /has no payment date/,
  );
});

function configureSheets(t: TestContext) {
  for (const [key, value] of Object.entries({
    GOOGLE_SHEETS_SCRIPT_URL: "https://example.com/exec",
    GOOGLE_SHEETS_SIGNING_SECRET: signingSecret,
  })) {
    const original = process.env[key];
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
    process.env[key] = value;
  }
}

test("posts a signed order.upsert and passes through created and updated", async (t) => {
  configureSheets(t);
  let status = "created";
  const fetchMock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ ok: true, status }),
  );
  const order = paidOrder();

  assert.deepEqual(await writeOrderRow(order), { ok: true, status: "created" });
  status = "updated";
  assert.deepEqual(await writeOrderRow(order), { ok: true, status: "updated" });

  const signed = JSON.parse(String(fetchMock.mock.calls[0].arguments[1]?.body));
  assert.deepEqual(JSON.parse(signed.body), {
    action: "order.upsert",
    payload: buildOrderSheetPayload(order),
  });
});

test("returns a storage error for every failed Sheets reply", async (t) => {
  configureSheets(t);
  const responses = [
    Response.json({ ok: false, code: "storage_busy" }),
    Response.json({ ok: true, status: "duplicate" }),
    Response.json({ ok: false, code: "unsupported_action" }),
    new Response("<html>error</html>"),
  ];
  t.mock.method(globalThis, "fetch", async () => {
    const response = responses.shift();
    if (response) return response;
    throw new Error("test network failure");
  });

  for (let call = 0; call < 5; call++) {
    assert.deepEqual(await writeOrderRow(paidOrder()), {
      ok: false,
      code: "storage_error",
    });
  }
});

test("missing book settings are named, not taken for a refusing book", async (t) => {
  for (const missing of [
    "GOOGLE_SHEETS_SCRIPT_URL",
    "GOOGLE_SHEETS_SIGNING_SECRET",
  ]) {
    configureSheets(t);
    const original = process.env[missing];
    delete process.env[missing];
    const fetchMock = t.mock.method(globalThis, "fetch", async () =>
      Response.json({ ok: true, status: "created" }),
    );

    await assert.rejects(writeOrderRow(paidOrder()), {
      name: "SettingError",
      setting: missing,
    });
    assert.equal(fetchMock.mock.callCount(), 0);
    fetchMock.mock.restore();
    process.env[missing] = original;
  }
});

test("a company buyer's NIP and company fill their columns, a private one's stay empty", () => {
  const plain = buildOrderSheetPayload(paidOrder());
  assert.equal(plain.nip, "");
  assert.equal(plain.companyLabel, "");

  const payload = buildOrderSheetPayload(
    paidOrder(
      {},
      {
        nip: "PL 123-456-32-18",
        name: "Psia Szkoła Anna Nowak",
        street: "ul. Leśna 12/4",
        postalCity: "05500 Piaseczno",
      },
    ),
  );
  assert.equal(payload.nip, "1234563218");
  assert.equal(
    payload.companyLabel,
    "Psia Szkoła Anna Nowak\nul. Leśna 12/4\n05-500 Piaseczno",
  );
});
