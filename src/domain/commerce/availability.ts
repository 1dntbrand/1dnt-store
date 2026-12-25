import { variantSizes, type ProductVariant } from "./catalog";
import { products } from "./products";

// What can be bought is set in src/domain/commerce/products.ts: a product,
// a colour, a size or a single "colour/size" can be marked sold out there.
// Everything else is made to order, up to the cart's line limit.

export const cartLineLimit = 99;

/** Whether this exact variant can be bought now. */
export function variantInStock({
  collection,
  kind,
  colour,
  size,
}: ProductVariant): boolean {
  const product = products[collection][kind];
  const colours: Readonly<Record<string, boolean>> = product.colours;
  const sizes: Readonly<Record<string, { inStock: boolean }>> = product.sizes;
  const soldOut: readonly string[] = product.soldOut;
  return (
    product.inStock &&
    colours[colour] === true &&
    sizes[size]?.inStock === true &&
    variantSizes({ collection, kind, colour }).includes(size) &&
    !soldOut.includes(`${colour}/${size}`)
  );
}

/** How many of this variant one cart line may hold: 0 when sold out. */
export function variantLimit(variant: ProductVariant) {
  return variantInStock(variant) ? cartLineLimit : 0;
}
