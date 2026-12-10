import assert from "node:assert/strict";
import { test } from "node:test";
import { isOrderResult } from "../../../src/domain/commerce/order-result";

const paid = {
  status: "paid",
  orderId: "ord_1",
  total: 28_299,
  lines: [{ id: "base/collar/khaki/S", qty: 1 }],
};

test("every result the server sends is recognised", () => {
  assert.equal(isOrderResult({ status: "not_found" }), true);
  for (const status of ["pending", "paid", "failed"]) {
    assert.equal(isOrderResult({ ...paid, status }), true, status);
  }
});

test("anything else is not a result, so the bag is never changed by it", () => {
  for (const value of [
    null,
    "paid",
    { ok: false, code: "storage_error" },
    { ...paid, status: "refunded" },
    { ...paid, orderId: 1 },
    { ...paid, total: "282.99" },
    { ...paid, lines: "all" },
    { ...paid, lines: [{ id: "x" }] },
    { ...paid, lines: [{ id: "x", qty: 0 }] },
    { ...paid, lines: [{ id: "x", qty: 1.5 }] },
  ]) {
    assert.equal(isOrderResult(value), false, JSON.stringify(value));
  }
});
