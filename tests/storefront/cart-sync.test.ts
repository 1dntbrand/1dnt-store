import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createStorefrontStore } from "../../src/features/storefront/store";
import {
  CART_LIFETIME_MS,
  CART_STORAGE_KEY,
} from "../../src/features/storefront/lib/storage";
import type { ProductVariant } from "../../src/domain/commerce/catalog";
import { memoryStorage } from "./memory-storage";

// Two tabs share one localStorage. The store reads it through `window` and
// writes it through the global: both point at one storage in memory here.
let storage: Storage;
beforeEach(() => {
  storage = memoryStorage();
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
  });
  Object.defineProperty(globalThis, "window", {
    value: { localStorage: storage, sessionStorage: memoryStorage() },
    configurable: true,
  });
});

const collar: ProductVariant = {
  collection: "base",
  kind: "collar",
  colour: "khaki",
  size: "S",
};
const leash: ProductVariant = {
  collection: "base",
  kind: "leash",
  colour: "black",
  size: "1.5",
};
const harness: ProductVariant = {
  collection: "base",
  kind: "harness",
  colour: "khaki",
  size: "S",
};

const ids = (store: ReturnType<typeof createStorefrontStore>) =>
  store.getState().cart.map(({ id }) => id);

/** What another tab saves: its bag, changed just now unless told. */
function saveFromAnotherTab(
  cart: { id: string; qty: number }[],
  savedAt = Date.now(),
) {
  const lines = cart.map(({ id, qty }) => {
    const [collection, kind, colour, size] = id.split("/");
    return { id, collection, kind, colour, size, qty };
  });
  storage.setItem(
    CART_STORAGE_KEY,
    JSON.stringify({ language: "pl", cart: lines, cartSavedAt: savedAt }),
  );
}

test("a bag paid in another tab does not come back with the next add", () => {
  const tab = createStorefrontStore("pl");
  tab.getState().addItems([collar]);
  tab.getState().addItems([leash]);
  const [collarId, leashId] = ids(tab);

  // The other tab's result page took the paid collar out.
  saveFromAnotherTab([{ id: leashId, qty: 1 }]);
  tab.getState().syncCart();
  assert.deepEqual(ids(tab), [leashId]);
  assert.equal(tab.getState().cartCount, 1);

  tab.getState().addItems([harness]);
  const saved = JSON.parse(storage.getItem(CART_STORAGE_KEY) ?? "null");
  assert.equal(
    saved.cart.some((line: { id: string }) => line.id === collarId),
    false,
  );
});

test("a bag that expired, or site data cleared, empties this tab too", () => {
  const tab = createStorefrontStore("pl");
  tab.getState().addItems([collar]);
  const [collarId] = ids(tab);

  saveFromAnotherTab(
    [{ id: collarId, qty: 1 }],
    Date.now() - CART_LIFETIME_MS - 1,
  );
  tab.getState().syncCart();
  assert.deepEqual(tab.getState().cart, []);

  tab.getState().addItems([collar]);
  storage.clear();
  tab.getState().syncCart();
  assert.deepEqual(tab.getState().cart, []);
});

test("the same bag from another tab leaves this one untouched", () => {
  const tab = createStorefrontStore("pl");
  tab.getState().addItems([collar]);
  const before = tab.getState().cart;
  tab.getState().setLanguage("en");
  tab.getState().syncCart();
  assert.equal(tab.getState().cart, before);
});
