import assert from "node:assert/strict";
import { test } from "node:test";
import {
  variantInStock,
  variantLimit,
} from "../../../src/domain/commerce/availability";
import {
  collections,
  itemPrice,
  variantColours,
  variantPrices,
  type ProductKind,
} from "../../../src/domain/commerce/catalog";
import { products } from "../../../src/domain/commerce/products";

const kinds: ProductKind[] = ["collar", "leash", "harness"];

test("prices come from the products file, in grosze", () => {
  assert.deepEqual(variantPrices("base", "collar"), {
    S: 15000,
    M: 17000,
    L: 19000,
  });
  assert.deepEqual(variantPrices("base", "leash"), {
    "1.5": 13000,
    "2.5": 19000,
  });
  assert.deepEqual(variantPrices("elegant", "harness"), {
    S: 23000,
    M: 25000,
    L: 31000,
  });
  assert.equal(
    itemPrice({
      collection: "base",
      kind: "harness",
      colour: "black",
      size: "L",
    }),
    31000,
  );
});

test("colours keep the order of the products file", () => {
  assert.deepEqual(variantColours("base", "collar"), [
    "black",
    "khaki",
    "orange",
  ]);
  assert.deepEqual(variantColours("elegant", "leash"), [
    "dark-brown",
    "coyote-brown",
  ]);
});

test("a colour switched off is sold out in every size", () => {
  for (const size of ["S", "M", "L"]) {
    const variant = {
      collection: "elegant",
      kind: "collar",
      colour: "coyote-brown",
      size,
    } as const;
    assert.equal(variantInStock(variant), false);
    assert.equal(variantLimit(variant), 0);
  }
  assert.equal(
    variantLimit({
      collection: "elegant",
      kind: "collar",
      colour: "dark-brown",
      size: "M",
    }),
    99,
  );
});

test("a product, a size or one colour/size can each be sold out", () => {
  const collar = products.base.collar as unknown as {
    inStock: boolean;
    sizes: Record<string, { inStock: boolean }>;
    soldOut: string[];
  };
  const variant = {
    collection: "base",
    kind: "collar",
    colour: "khaki",
    size: "M",
  } as const;
  const restore = { inStock: collar.inStock, soldOut: collar.soldOut };
  try {
    collar.soldOut = ["khaki/M"];
    assert.equal(variantInStock(variant), false);
    assert.equal(variantInStock({ ...variant, size: "S" }), true);
    collar.soldOut = [];
    collar.sizes.M.inStock = false;
    assert.equal(variantInStock({ ...variant, colour: "black" }), false);
    collar.sizes.M.inStock = true;
    collar.inStock = false;
    assert.equal(variantInStock({ ...variant, size: "S" }), false);
  } finally {
    collar.inStock = restore.inStock;
    collar.soldOut = restore.soldOut;
    collar.sizes.M.inStock = true;
  }
});

test("every product lists colours and priced sizes", () => {
  for (const collection of collections)
    for (const kind of kinds) {
      assert.ok(
        variantColours(collection, kind).length > 0,
        `${collection}/${kind}`,
      );
      for (const price of Object.values(variantPrices(collection, kind)))
        assert.ok(
          Number.isInteger(price) && price > 0,
          `${collection}/${kind}`,
        );
    }
});
