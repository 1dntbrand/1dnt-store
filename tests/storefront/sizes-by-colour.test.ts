import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { products, type Product } from "../../src/domain/commerce/products";
import { quoteCart } from "../../src/domain/commerce/quote-cart";
import {
  CART_STORAGE_KEY,
  defaultFields,
} from "../../src/features/storefront/lib/storage";
import { createStorefrontStore } from "../../src/features/storefront/store";
import { memoryStorage } from "./memory-storage";

let local: Storage;
let session: Storage;
beforeEach(() => {
  local = memoryStorage();
  session = memoryStorage();
  for (const [name, value] of Object.entries({
    localStorage: local,
    sessionStorage: session,
    window: { localStorage: local, sessionStorage: session },
  }))
    Object.defineProperty(globalThis, name, { value, configurable: true });
});

const places = [
  ["leashColour", "length"],
  ["collarSetLeashColour", "collarSetLeashLength"],
  ["harnessSetLeashColour", "harnessSetLeashLength"],
] as const;

test("choosing a two-colour leash moves the length to 2.5 m", () => {
  for (const [colour, length] of places) {
    const store = createStorefrontStore("pl");
    assert.equal(store.getState().fields[length], "1.5");
    store.getState().setField(colour, "khaki-orange");
    assert.equal(store.getState().fields[length], "2.5");
    store.getState().setField(length, "1.5");
    assert.equal(store.getState().fields[length], "2.5");
    // One-colour leashes keep both lengths.
    store.getState().setField(colour, "black");
    store.getState().setField(length, "1.5");
    assert.equal(store.getState().fields[length], "1.5");
  }
});

test("a choice saved before the change opens on a length that exists", () => {
  session.setItem(
    "one-identity-selection-v1",
    JSON.stringify({
      fields: { ...defaultFields, leashColour: "black-orange", length: "1.5" },
    }),
  );
  const store = createStorefrontStore("pl");
  store.getState().restore();
  assert.equal(store.getState().fields.leashColour, "black-orange");
  assert.equal(store.getState().fields.length, "2.5");
});

test("a short two-colour leash leaves an old bag and is refused at checkout", () => {
  const line = (colour: string) => ({
    id: `base/leash/${colour}/1.5`,
    collection: "base",
    kind: "leash",
    colour,
    size: "1.5",
    qty: 1,
  });
  local.setItem(
    CART_STORAGE_KEY,
    JSON.stringify({
      language: "pl",
      cart: [line("khaki-orange"), line("black")],
      cartSavedAt: Date.now(),
    }),
  );
  const store = createStorefrontStore("pl");
  store.getState().restore();
  assert.deepEqual(
    store.getState().cart.map(({ id }) => id),
    ["base/leash/black/1.5"],
  );
  assert.deepEqual(quoteCart([line("khaki-orange")]), {
    ok: false,
    code: "invalid_variant",
  });
});

test("any product can limit a colour to some sizes", () => {
  const cases = [
    ["base", "collar", "collarColour", "collarProductSize", "khaki"],
    ["base", "harness", "harnessColour", "harnessSize", "orange"],
    [
      "elegant",
      "collar",
      "elegantCollarColour",
      "elegantCollarSize",
      "coyote-brown",
    ],
  ] as const;
  for (const [collection, kind, colourField, sizeField, colour] of cases) {
    const product: Product = products[collection][kind];
    product.sizesByColour = { [colour]: ["L"] };
    try {
      const store = createStorefrontStore("pl");
      // Start from another colour, so the choice is a real change.
      const other = Object.keys(product.colours).find((id) => id !== colour)!;
      store.getState().setField(colourField, other);
      store.getState().setField(sizeField, "S");
      store.getState().setField(colourField, colour);
      assert.equal(store.getState().fields[sizeField], "L", sizeField);
    } finally {
      delete product.sizesByColour;
    }
  }
});
