import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createStorefrontStore } from "../../src/features/storefront/store";
import type { ProductVariant } from "../../src/domain/commerce/catalog";
import { memoryStorage } from "./memory-storage";

beforeEach(() => {
  const storage = memoryStorage();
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

const lines = (store: ReturnType<typeof createStorefrontStore>) =>
  store.getState().cart.map(({ id, qty }) => [id, qty]);

test("a removed set comes back whole with undo", () => {
  const store = createStorefrontStore("pl");
  store.getState().addItems([collar, leash]);
  const before = lines(store);
  const removal = store
    .getState()
    .cart.map(({ id, qty }) => ({ id, qty: qty - 1 }));

  store.getState().removeItems(removal, "Zestaw z 2 produktów");
  assert.deepEqual(lines(store), []);
  assert.equal(store.getState().lastRemoved?.label, "Zestaw z 2 produktów");

  store.getState().undoRemove();
  assert.deepEqual(lines(store), before);
  assert.equal(store.getState().lastRemoved, null);
});

test("any other change to the bag ends the chance to undo", () => {
  const store = createStorefrontStore("pl");
  store.getState().addItems([collar]);
  store.getState().addItems([leash]);
  const [collarLine] = store.getState().cart;
  store.getState().removeItems([{ id: collarLine.id, qty: 0 }], "Obroża");
  assert.ok(store.getState().lastRemoved);

  store.getState().addItems([leash]);
  assert.equal(store.getState().lastRemoved, null);
  // Undo now does nothing: the leash added after the removal stays.
  store.getState().undoRemove();
  assert.deepEqual(lines(store), [["base/leash/black/1.5", 2]]);
});

test("closing the bag drops the undo note", () => {
  const store = createStorefrontStore("pl");
  store.getState().addItems([collar]);
  store.getState().openDialog("cartPanel");
  const [line] = store.getState().cart;
  store.getState().removeItems([{ id: line.id, qty: 0 }], "Obroża");
  assert.ok(store.getState().lastRemoved);
  store.getState().closeDialog();
  assert.equal(store.getState().lastRemoved, null);
});

test("a removal that changes nothing leaves no note", () => {
  const store = createStorefrontStore("pl");
  store.getState().addItems([collar]);
  store.getState().removeItems([{ id: "not/in/the/bag", qty: 0 }], "Nic");
  assert.equal(store.getState().lastRemoved, null);
});
