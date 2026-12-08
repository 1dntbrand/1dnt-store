import assert from "node:assert/strict";
import { test } from "node:test";
import { errorSummary } from "../../../src/server/http/error-summary";

test("a Postgres error keeps its class and SQLSTATE, not the failing row", () => {
  const error = Object.assign(
    new Error('new row violates check constraint "orders_refund_within_total"'),
    {
      code: "23514",
      detail:
        'Failing row contains (ord_1, {"contact": {"email": "anna@example.com"}})',
    },
  );
  const summary = errorSummary(error);
  assert.deepEqual(summary, { name: "Error", code: "23514" });
  assert.ok(!JSON.stringify(summary).includes("anna@example.com"));
});

test("a message never reaches the summary", () => {
  const summary = errorSummary(
    new TypeError("fetch https://api.telegram.org/bot123:SECRET failed"),
  );
  assert.deepEqual(summary, { name: "TypeError" });
});

test("a code that is not a short identifier is dropped", () => {
  const error = Object.assign(new Error("x"), {
    code: "anna@example.com is not allowed here, really not",
  });
  assert.deepEqual(errorSummary(error), { name: "Error" });
  assert.deepEqual(errorSummary(Object.assign(new Error("x"), { code: 42 })), {
    name: "Error",
  });
});

test("a thrown value that is not an Error is named by its type", () => {
  assert.deepEqual(errorSummary("anna@example.com"), { name: "string" });
  assert.deepEqual(errorSummary(null), { name: "object" });
});
