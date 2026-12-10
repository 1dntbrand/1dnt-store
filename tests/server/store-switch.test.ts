import assert from "node:assert/strict";
import { test } from "node:test";
import { staysOpenWhenClosed, whenClosed } from "../../src/server/store-switch";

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

test("a closed store shows the placeholder only at public pages", () => {
  assert.equal(whenClosed("/"), "placeholder");
  assert.equal(whenClosed("/api/checkout"), "closed-api");
  assert.equal(whenClosed("/api"), "closed-api");
  assert.equal(whenClosed("/checkout/result"), "open");
  assert.equal(whenClosed("/api/stripe/webhook"), "open");
  for (const path of [
    "/made-up",
    "/checkout",
    "/checkout/result/x",
    "/wp-admin",
  ])
    assert.equal(whenClosed(path), "not-found", path);
});
