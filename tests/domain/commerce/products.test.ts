import assert from "node:assert/strict";
import { test } from "node:test";
import {
  variantInStock,
  variantLimit,
} from "../../../src/domain/commerce/availability";
import {
  collections,
  isProductVariant,
  itemPrice,
  variantColours,
  variantPrices,
  variantSizes,
  type ProductKind,
} from "../../../src/domain/commerce/catalog";
import { products, type Product } from "../../../src/domain/commerce/products";
import { sellOut } from "../../sell-out";

sellOut("elegant", "collar", "saddle-brown");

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
    "saddle-brown",
  ]);
});

test("a colour switched off is sold out in every size", () => {
  for (const size of ["S", "M", "L"]) {
    const variant = {
      collection: "elegant",
      kind: "collar",
      colour: "saddle-brown",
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

test("two-colour leashes are made in 2.5 m only", () => {
  const leash = { collection: "base", kind: "leash" } as const;
  for (const colour of ["khaki-orange", "black-orange"]) {
    assert.deepEqual(variantSizes({ ...leash, colour }), ["2.5"]);
    const short = { ...leash, colour, size: "1.5" };
    assert.equal(isProductVariant(short), false);
    assert.equal(variantInStock(short), false);
    const long = { ...leash, colour, size: "2.5" };
    assert.equal(isProductVariant(long), true);
    assert.equal(variantLimit(long), 99);
  }
  assert.deepEqual(variantSizes({ ...leash, colour: "khaki" }), ["1.5", "2.5"]);
});

test("colours limited to some sizes name real colours and sizes", () => {
  for (const collection of collections)
    for (const kind of kinds) {
      const product: Product = products[collection][kind];
      for (const [colour, sizes] of Object.entries(
        product.sizesByColour ?? {},
      )) {
        assert.ok(colour in product.colours, `${collection}/${kind}/${colour}`);
        assert.ok(sizes.length > 0);
        for (const size of sizes) assert.ok(size in product.sizes, size);
      }
    }
});
