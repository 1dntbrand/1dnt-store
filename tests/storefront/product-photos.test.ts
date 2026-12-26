import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  collections,
  variantColours,
  variantSizes,
  type ProductKind,
} from "../../src/domain/commerce/catalog";
import placeholders from "../../src/features/storefront/data/image-placeholders.json";
import { variantPhotos } from "../../src/features/storefront/data/product-photos";

const kinds: ProductKind[] = ["collar", "leash", "harness"];
const listed = new Set<string>();
for (const collection of collections)
  for (const kind of kinds)
    for (const colour of variantColours(collection, kind))
      for (const size of variantSizes({ collection, kind, colour }))
        for (const photo of variantPhotos({ collection, kind, colour, size }))
          listed.add(photo);

test("every product photo has its file and its blurred preview", () => {
  assert.ok(listed.size > 0);
  for (const photo of listed) {
    assert.ok(existsSync(`public${photo}`), `${photo} has no file`);
    assert.ok(photo in placeholders, `${photo} has no preview`);
  }
});

test("every file and every listed photo belongs to a product on sale", () => {
  const files = readdirSync("public/assets/products")
    .filter((name) => name.endsWith(".webp"))
    .map((name) => `/assets/products/${name}`);
  assert.deepEqual(files.sort(), [...listed].sort());

  // A photo listed under a mistyped key would never be shown.
  const source = readFileSync(
    "src/features/storefront/data/product-photos.ts",
    "utf8",
  );
  for (const [, name] of source.matchAll(/"(dscf\w+)"/g))
    assert.ok(listed.has(`/assets/products/${name}.webp`), name);
});

test("no preview is left without its photo", () => {
  for (const photo of Object.keys(placeholders))
    assert.ok(existsSync(`public${photo}`), photo);
});
