import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { products, type Product } from "../../src/domain/commerce/products";
import { createStorefrontStore } from "../../src/features/storefront/store";
import { memoryStorage } from "./memory-storage";

beforeEach(() => {
  const localStorage = memoryStorage();
  const sessionStorage = memoryStorage();
  for (const [name, value] of Object.entries({
    localStorage,
    sessionStorage,
    window: { localStorage, sessionStorage },
  }))
    Object.defineProperty(globalThis, name, { value, configurable: true });
});

const fieldsOf = (store: ReturnType<typeof createStorefrontStore>) =>
  store.getState().fields;

test("a set opens in the product's own colour", () => {
  const fields = fieldsOf(createStorefrontStore("pl"));
  assert.equal(fields.collarSetLeashColour, fields.collarColour);
  assert.equal(fields.collarBundleColour, fields.leashColour);
  assert.equal(fields.harnessSetLeashColour, fields.harnessColour);
  assert.equal(fields.tripleCollarColour, fields.harnessColour);
  assert.equal(fields.elegantCollarSetLeashColour, fields.elegantCollarColour);
  assert.equal(fields.elegantLeashSetCollarColour, fields.elegantLeashColour);
});

test("the rest of the set follows the product's colour", () => {
  const store = createStorefrontStore("pl");
  store.getState().chooseOption("leashColour", "orange", "leash");
  assert.equal(fieldsOf(store).collarBundleColour, "orange");
  store.getState().chooseOption("collarColour", "black", "collar");
  assert.equal(fieldsOf(store).collarSetLeashColour, "black");
  store.getState().chooseOption("harnessColour", "orange", "harness");
  assert.equal(fieldsOf(store).harnessSetLeashColour, "orange");
  assert.equal(fieldsOf(store).tripleCollarColour, "orange");
});

test("two colours: the same leash, and a collar in the first of the two", () => {
  const store = createStorefrontStore("pl");
  store.getState().chooseOption("harnessColour", "black-orange", "harness");
  assert.equal(fieldsOf(store).harnessSetLeashColour, "black-orange");
  assert.equal(fieldsOf(store).harnessSetLeashLength, "2.5");
  assert.equal(fieldsOf(store).tripleCollarColour, "black");
  // Back to one colour: the dearer 2.5 m does not stay behind.
  store.getState().chooseOption("harnessColour", "khaki", "harness");
  assert.equal(fieldsOf(store).harnessSetLeashColour, "khaki");
  assert.equal(fieldsOf(store).harnessSetLeashLength, "1.5");
});

test("a colour and a length the shopper chose for the set stay", () => {
  const store = createStorefrontStore("pl");
  store.getState().setField("harnessSetLeashColour", "black");
  store.getState().setField("harnessSetLeashLength", "2.5");
  store.getState().chooseOption("harnessColour", "orange", "harness");
  assert.equal(fieldsOf(store).harnessSetLeashColour, "black");
  assert.equal(fieldsOf(store).harnessSetLeashLength, "2.5");
  // The untouched piece still follows.
  assert.equal(fieldsOf(store).tripleCollarColour, "orange");
});

test("a sold-out colour is not offered in a set", () => {
  const leash: Product = products.base.leash;
  leash.colours.orange = false;
  try {
    const store = createStorefrontStore("pl");
    store.getState().chooseOption("collarColour", "orange", "collar");
    assert.equal(fieldsOf(store).collarSetLeashColour, "khaki");
  } finally {
    leash.colours.orange = true;
  }
});
