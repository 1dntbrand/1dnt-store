import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CLEARED_ORDERS_KEY,
  isCartCleared,
  markCartCleared,
  paidCartCleanup,
} from "../../src/features/storefront/lib/paid-cart";
import type { CartItem } from "../../src/domain/commerce/catalog";

const line = (id: string, qty: number) =>
  ({
    id,
    qty,
    collection: "base",
    kind: "collar",
    colour: "x",
    size: "S",
  }) as CartItem;

const collar = "base/collar/khaki/S";
const leash = "base/leash/black/1.5";
const harness = "base/harness/black/M";

test("paid lines with the same quantity leave the bag", () => {
  assert.deepEqual(
    paidCartCleanup(
      [line(collar, 1), line(leash, 2)],
      [
        { id: collar, qty: 1 },
        { id: leash, qty: 2 },
      ],
    ),
    { remove: [collar, leash], check: [] },
  );
});

test("a product added after the payment stays in the bag", () => {
  assert.deepEqual(
    paidCartCleanup(
      [line(collar, 1), line(harness, 1)],
      [{ id: collar, qty: 1 }],
    ),
    { remove: [collar], check: [] },
  );
});

test("a paid product whose quantity changed stays, and is to be checked", () => {
  // One more of the same leash was added in another tab: the bag cannot
  // tell the paid units from the new one.
  assert.deepEqual(
    paidCartCleanup(
      [line(collar, 1), line(leash, 3)],
      [
        { id: collar, qty: 1 },
        { id: leash, qty: 2 },
      ],
    ),
    { remove: [collar], check: [leash] },
  );
  assert.deepEqual(paidCartCleanup([line(leash, 1)], [{ id: leash, qty: 2 }]), {
    remove: [],
    check: [leash],
  });
});

test("paid products already gone from the bag change nothing", () => {
  assert.deepEqual(
    paidCartCleanup([line(harness, 1)], [{ id: collar, qty: 1 }]),
    { remove: [], check: [] },
  );
  assert.deepEqual(paidCartCleanup([], [{ id: collar, qty: 1 }]), {
    remove: [],
    check: [],
  });
});

// --- Once per order -----------------------------------------------------------

const memoryStorage = (broken = false): Storage => {
  const data = new Map<string, string>();
  const guard = () => {
    if (broken) throw new Error("SecurityError");
  };
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    key: (index) => [...data.keys()][index] ?? null,
    getItem: (name) => {
      guard();
      return data.get(name) ?? null;
    },
    setItem: (name, value) => {
      guard();
      data.set(name, String(value));
    },
    removeItem: (name) => {
      data.delete(name);
    },
  };
};

test("an order's bag cleanup is remembered, so a reload skips it", () => {
  const storage = memoryStorage();
  assert.equal(isCartCleared(storage, "ord_1"), false);
  markCartCleared(storage, "ord_1");
  assert.equal(isCartCleared(storage, "ord_1"), true);
  assert.equal(isCartCleared(storage, "ord_2"), false);
});

test("only recent orders are remembered", () => {
  const storage = memoryStorage();
  for (let i = 0; i < 25; i += 1) markCartCleared(storage, `ord_${i}`);
  assert.equal(isCartCleared(storage, "ord_0"), false);
  assert.equal(isCartCleared(storage, "ord_24"), true);
  assert.equal(
    JSON.parse(storage.getItem(CLEARED_ORDERS_KEY) ?? "[]").length,
    20,
  );
});

test("broken or blocked storage never throws", () => {
  const storage = memoryStorage();
  storage.setItem(CLEARED_ORDERS_KEY, "{");
  assert.equal(isCartCleared(storage, "ord_1"), false);
  const blocked = memoryStorage(true);
  assert.equal(isCartCleared(blocked, "ord_1"), false);
  assert.doesNotThrow(() => markCartCleared(blocked, "ord_1"));
});
