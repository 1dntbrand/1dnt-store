import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CART_LIFETIME_MS,
  CART_STORAGE_KEY,
  isCartFresh,
  renewCartLifetime,
} from "../../src/features/storefront/lib/storage";
import { memoryStorage } from "./memory-storage";

const now = Date.UTC(2026, 11, 5, 12);

test("a bag is kept for a week", () => {
  assert.equal(isCartFresh(now, now), true);
  assert.equal(CART_LIFETIME_MS, 7 * 24 * 60 * 60 * 1000);
  assert.equal(isCartFresh(now - CART_LIFETIME_MS + 1, now), true);
});

test("a bag left for a week or more starts empty", () => {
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

test("going to the payment page restarts the week and keeps the bag", () => {
  const storage = memoryStorage();
  const cart = [{ id: "base/collar/khaki/S", qty: 1 }];
  const savedAt = now - CART_LIFETIME_MS + 60_000;
  storage.setItem(
    CART_STORAGE_KEY,
    JSON.stringify({ language: "pl", cart, cartSavedAt: savedAt }),
  );

  renewCartLifetime(storage, now);

  const saved = JSON.parse(storage.getItem(CART_STORAGE_KEY) ?? "null");
  assert.deepEqual(saved, { language: "pl", cart, cartSavedAt: now });
  // A cancel two minutes later finds the bag, not an expired one.
  assert.equal(isCartFresh(saved.cartSavedAt, now + 120_000), true);
});

test("renewing with nothing saved or a blocked storage does nothing", () => {
  const storage = memoryStorage();
  renewCartLifetime(storage, now);
  assert.equal(storage.getItem(CART_STORAGE_KEY), null);
  assert.doesNotThrow(() => renewCartLifetime(memoryStorage(true), now));
});
