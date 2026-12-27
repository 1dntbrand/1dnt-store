import type { Collection, ProductKind } from "../src/domain/commerce/catalog";
import { products, type Product } from "../src/domain/commerce/products";

/**
 * Sells out a colour for the rest of the test file, so no test depends on
 * what the store really has in stock. Each file runs in its own process.
 */
export function sellOut(
  collection: Collection,
  kind: ProductKind,
  colour: string,
) {
  const product: Product = products[collection][kind];
  product.colours[colour] = false;
}
