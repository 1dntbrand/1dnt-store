import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  alertPaymentRejected,
  paymentRejectedAlert,
  reportsRejection,
  type PaymentRejection,
} from "../../../src/server/orders/payment-alerts";

const codes: PaymentRejection[] = [
  "amount_mismatch",
  "currency_mismatch",
  "session_mismatch",
  "unexpected_state",
  "order_not_found",
];

test("the signal names the order, the reason and where it came from", () => {
  const text = paymentRejectedAlert("ord_1", "amount_mismatch", "webhook");
  assert.ok(text.includes("ord_1"), text);
  assert.ok(text.includes("amount_mismatch"), text);
  assert.ok(text.includes("webhook"), text);
});

test("the order id is escaped for Telegram's HTML mode", () => {
  const text = paymentRejectedAlert("ord_<b>&", "session_mismatch", "return");
  assert.ok(text.includes("ord_&lt;b&gt;&amp;"), text);
});

test("the webhook reports every refusal", () => {
  for (const code of codes)
    assert.equal(reportsRejection(code, "webhook"), true);
});

test("the page and the schedule do not repeat refusals that are not stored", () => {
  for (const source of ["return", "reconcile"] as const) {
    assert.equal(reportsRejection("currency_mismatch", source), false);
    assert.equal(reportsRejection("order_not_found", source), false);
    assert.equal(reportsRejection("amount_mismatch", source), true);
    assert.equal(reportsRejection("session_mismatch", source), true);
    assert.equal(reportsRejection("unexpected_state", source), true);
  }
});

const quiet = (t: TestContext) => t.mock.method(console, "error", () => {});

test("a signal is sent once to the given chat", async (t) => {
  quiet(t);
  const sent: string[] = [];
  await alertPaymentRejected(
    "ord_1",
    "unexpected_state",
    "reconcile",
    async (text) => {
      sent.push(text);
      return { ok: true, messageId: 1 };
    },
  );
  assert.equal(sent.length, 1);
  assert.ok(sent[0].includes("ord_1"));
});

test("a missing chat or a failed send never throws", async (t) => {
  const errors = quiet(t);
  await alertPaymentRejected(
    "ord_1",
    "amount_mismatch",
    "webhook",
    async () => {
      throw new Error("TELEGRAM_ALERT_CHAT_ID or token 123:SECRET is not set");
    },
  );
  await alertPaymentRejected(
    "ord_1",
    "amount_mismatch",
    "webhook",
    async () => ({
      ok: false,
      retry: true,
      reason: "timeout",
    }),
  );
  assert.equal(errors.mock.callCount(), 2);
  const logged = JSON.stringify(errors.mock.calls.map((c) => c.arguments));
  assert.ok(!logged.includes("SECRET"), logged);
});
