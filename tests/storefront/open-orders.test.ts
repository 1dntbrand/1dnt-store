import assert from "node:assert/strict";
import { test } from "node:test";
import {
  OPEN_ORDERS_KEY,
  forgetOpenOrder,
  readOpenOrders,
  rememberOpenOrder,
  resultLinkFrom,
} from "../../src/features/storefront/lib/open-orders";
import { memoryStorage } from "./memory-storage";

const origin = "https://1dnt.eu";
const now = Date.UTC(2026, 11, 10, 12);
// An expiry 30 days ahead, in seconds, as the server signs it.
const expires = String(Math.floor(now / 1000) + 30 * 24 * 60 * 60);
const link = (order: string, at = expires) => ({
  order,
  expires: at,
  token: `t-${order}`,
});

// --- The link from the server -------------------------------------------

test("a result link on this site gives its order, expiry and token", () => {
  assert.deepEqual(
    resultLinkFrom(
      `${origin}/checkout/result?order=ord_1&expires=${expires}&token=abc`,
      origin,
    ),
    { order: "ord_1", expires, token: "abc" },
  );
});

test("a link elsewhere, to another page or with a missing part is ignored", () => {
  for (const url of [
    `https://evil.example/checkout/result?order=ord_1&expires=${expires}&token=abc`,
    `${origin}/pl?order=ord_1&expires=${expires}&token=abc`,
    `${origin}/checkout/result?order=ord_1&expires=${expires}`,
    `${origin}/checkout/result?order=&expires=${expires}&token=abc`,
    `${origin}/checkout/result?order=ord_1&expires=soon&token=abc`,
    "not a url",
  ]) {
    assert.equal(resultLinkFrom(url, origin), null, url);
  }
});

// --- Remembering ---------------------------------------------------------

test("remembered orders are read back, oldest first", () => {
  const storage = memoryStorage();
  rememberOpenOrder(storage, link("ord_1"));
  rememberOpenOrder(storage, link("ord_2"));
  assert.deepEqual(readOpenOrders(storage, now), [
    link("ord_1"),
    link("ord_2"),
  ]);
});

test("the same order twice is kept once, as the latest", () => {
  const storage = memoryStorage();
  rememberOpenOrder(storage, link("ord_1"));
  rememberOpenOrder(storage, link("ord_2"));
  rememberOpenOrder(storage, link("ord_1"));
  assert.deepEqual(
    readOpenOrders(storage, now).map(({ order }) => order),
    ["ord_2", "ord_1"],
  );
});

test("only the five latest orders are kept", () => {
  const storage = memoryStorage();
  for (let i = 1; i <= 7; i += 1) rememberOpenOrder(storage, link(`ord_${i}`));
  assert.deepEqual(
    readOpenOrders(storage, now).map(({ order }) => order),
    ["ord_3", "ord_4", "ord_5", "ord_6", "ord_7"],
  );
});

test("an order whose link has expired is no longer asked about", () => {
  const storage = memoryStorage();
  rememberOpenOrder(storage, link("old", String(now / 1000)));
  rememberOpenOrder(storage, link("ord_1"));
  assert.deepEqual(
    readOpenOrders(storage, now).map(({ order }) => order),
    ["ord_1"],
  );
});

test("a forgotten order is gone, and the last one takes the key with it", () => {
  const storage = memoryStorage();
  rememberOpenOrder(storage, link("ord_1"));
  rememberOpenOrder(storage, link("ord_2"));
  forgetOpenOrder(storage, "ord_1");
  assert.deepEqual(readOpenOrders(storage, now), [link("ord_2")]);
  forgetOpenOrder(storage, "ord_2");
  assert.equal(storage.getItem(OPEN_ORDERS_KEY), null);
});

test("broken or foreign data reads as no orders", () => {
  const storage = memoryStorage();
  for (const raw of ["{", '"text"', '{"order":"x"}', '[{"order":1}]']) {
    storage.setItem(OPEN_ORDERS_KEY, raw);
    assert.deepEqual(readOpenOrders(storage, now), [], raw);
  }
  storage.setItem(
    OPEN_ORDERS_KEY,
    JSON.stringify([{ order: "x" }, link("ord_1")]),
  );
  assert.deepEqual(readOpenOrders(storage, now), [link("ord_1")]);
});

test("a blocked storage neither throws nor remembers", () => {
  const storage = memoryStorage(true);
  assert.doesNotThrow(() => rememberOpenOrder(storage, link("ord_1")));
  assert.doesNotThrow(() => forgetOpenOrder(storage, "ord_1"));
  assert.deepEqual(readOpenOrders(storage, now), []);
});
