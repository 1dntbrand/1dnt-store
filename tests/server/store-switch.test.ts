import assert from "node:assert/strict";
import { test } from "node:test";
import { staysOpenWhenClosed } from "../../src/server/store-switch";

test("finishing a paid order keeps working while the store is closed", () => {
  for (const path of [
    "/api/stripe/webhook",
    "/checkout/result",
    "/api/checkout/result",
    "/api/tasks/notifications",
    "/api/telegram/webhook",
    "/api/orders/sheet",
  ]) {
    assert.equal(staysOpenWhenClosed(path), true, path);
  }
});

test("new orders, forms and the shop itself close", () => {
  for (const path of [
    "/",
    "/api/checkout",
    "/api/restock",
    "/checkout",
    "/checkout/result/x",
    "/api/checkout/result-x",
    "/api/stripe/webhook/extra",
    "/api/tasks",
    "/api/stripe",
    "/api/telegram",
  ]) {
    assert.equal(staysOpenWhenClosed(path), false, path);
  }
});
