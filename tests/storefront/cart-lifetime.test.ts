import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CART_LIFETIME_MS,
  isCartFresh,
} from "../../src/features/storefront/lib/storage";

const now = Date.UTC(2026, 11, 5, 12);

test("a bag changed within the last day is kept", () => {
  assert.equal(isCartFresh(now, now), true);
  assert.equal(isCartFresh(now - CART_LIFETIME_MS + 1, now), true);
});

test("a bag left for a day or more starts empty", () => {
  assert.equal(isCartFresh(now - CART_LIFETIME_MS, now), false);
  assert.equal(isCartFresh(now - 3 * CART_LIFETIME_MS, now), false);
});

test("a bag saved before the time was kept, or with a broken time, is old", () => {
  for (const savedAt of [
    undefined,
    null,
    "yesterday",
    Number.NaN,
    now + 60_000,
  ]) {
    assert.equal(isCartFresh(savedAt, now), false, String(savedAt));
  }
});
