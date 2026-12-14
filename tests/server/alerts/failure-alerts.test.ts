import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  AlertGate,
  checkoutFailureAlert,
  isReportedCheckoutFailure,
  reportCheckoutFailure,
  reportScheduledFailure,
  scheduledRunAlert,
  type AlertRule,
  type ReportDeps,
} from "../../../src/server/alerts/failure-alerts";
import type { SendResult } from "../../../src/server/integrations/telegram";

const minute = 60_000;
const once: AlertRule = { repeats: 1, withinMs: minute, quietMs: 30 * minute };
const thrice: AlertRule = {
  repeats: 3,
  withinMs: 10 * minute,
  quietMs: 30 * minute,
};

// --- The gate ----------------------------------------------------------------

test("a failure that counts at once is signalled, then quiet for a while", () => {
  const gate = new AlertGate();
  assert.equal(gate.record("a", 0, once), true);
  assert.equal(gate.record("a", 10 * minute, once), false);
  assert.equal(gate.record("a", 29 * minute, once), false);
  assert.equal(gate.record("a", 30 * minute, once), true);
});

test("a temporary failure is signalled once it repeats within the window", () => {
  const gate = new AlertGate();
  assert.equal(gate.record("a", 0, thrice), false);
  assert.equal(gate.record("a", 4 * minute, thrice), false);
  assert.equal(gate.record("a", 8 * minute, thrice), true);
  // Quiet now, and the count starts again after the quiet time.
  assert.equal(gate.record("a", 9 * minute, thrice), false);
});

test("failures spread wider than the window are not signalled", () => {
  const gate = new AlertGate();
  for (const at of [0, 6, 12, 18, 24].map((m) => m * minute)) {
    assert.equal(gate.record("a", at, thrice), false, String(at));
  }
});

test("each failure has its own count and quiet time", () => {
  const gate = new AlertGate();
  assert.equal(gate.record("a", 0, once), true);
  assert.equal(gate.record("b", 0, once), true);
  assert.equal(gate.record("a", minute, once), false);
});

// --- What is signalled -------------------------------------------------------

test("only failures that turn every shopper away are signalled", () => {
  for (const code of [
    "stripe_rejected",
    "amount_mismatch",
    "internal_error",
    "storage_error",
    "stripe_unavailable",
    "pickup_unavailable",
  ]) {
    assert.equal(isReportedCheckoutFailure(code), true, code);
  }
  for (const code of [
    "invalid_input",
    "out_of_stock",
    "pickup_unsupported",
    "attempt_closed",
    "already_paid",
    "rate_limited",
    "toString",
  ]) {
    assert.equal(isReportedCheckoutFailure(code), false, code);
  }
});

test("a checkout signal names the code and how often it happened", () => {
  const text = checkoutFailureAlert("storage_error");
  assert.ok(text.includes("storage_error"), text);
  assert.ok(text.includes("3 раза за 10 минут"), text);
  assert.ok(checkoutFailureAlert("stripe_rejected").includes("с первого раза"));
});

test("a schedule signal names the parts that failed", () => {
  const text = scheduledRunAlert(["reconcile", "forget"]);
  assert.ok(text.includes("сверка оплат"), text);
  assert.ok(text.includes("удаление старых контактов"), text);
  assert.ok(!text.includes("отправка уведомлений"), text);
});

// --- Sending ------------------------------------------------------------------

function fakeDeps(
  result: SendResult | "throws" = { ok: true, messageId: 1 },
): ReportDeps & { sent: string[] } {
  const sent: string[] = [];
  let at = 0;
  return {
    sent,
    gate: new AlertGate(),
    now: () => new Date((at += minute)),
    async send(text) {
      if (result === "throws") throw new Error("TELEGRAM_BOT_TOKEN is not set");
      sent.push(text);
      return result;
    },
  };
}

const quiet = (t: TestContext) => t.mock.method(console, "error", () => {});

test("a broken setting is signalled at once, and only once", async () => {
  const deps = fakeDeps();
  await reportCheckoutFailure("stripe_rejected", deps);
  await reportCheckoutFailure("stripe_rejected", deps);
  assert.equal(deps.sent.length, 1);
  assert.ok(deps.sent[0].includes("stripe_rejected"));
});

test("an outage is signalled on its third failure", async () => {
  const deps = fakeDeps();
  await reportCheckoutFailure("pickup_unavailable", deps);
  await reportCheckoutFailure("pickup_unavailable", deps);
  assert.equal(deps.sent.length, 0);
  await reportCheckoutFailure("pickup_unavailable", deps);
  assert.equal(deps.sent.length, 1);
});

test("a failed run is signalled", async () => {
  const deps = fakeDeps();
  await reportScheduledFailure(["deliver"], deps);
  assert.equal(deps.sent.length, 1);
  assert.ok(deps.sent[0].includes("отправка уведомлений"));
});

test("a signal that cannot be sent is logged, never thrown", async (t) => {
  const errors = quiet(t);
  await assert.doesNotReject(
    reportCheckoutFailure("internal_error", fakeDeps("throws")),
  );
  await assert.doesNotReject(
    reportScheduledFailure(
      ["reconcile"],
      fakeDeps({ ok: false, retry: true, reason: "network" }),
    ),
  );
  assert.deepEqual(
    errors.mock.calls.map((call) => call.arguments),
    [
      [
        "Failure alert not sent",
        { key: "checkout:internal_error", reason: "not_sent" },
      ],
      ["Failure alert not sent", { key: "schedule", reason: "not_delivered" }],
    ],
  );
});
