import { products, type Product } from "./products";
import { shippingFor } from "./shipping";

export type ProductKind = "collar" | "leash" | "harness";
export const collections = ["base", "elegant"] as const;
export type Collection = (typeof collections)[number];

/** Size → price in grosze, in the order of src/domain/commerce/products.ts. */
const sizePrices = (collection: Collection, kind: ProductKind) =>
  Object.fromEntries(
    Object.entries(products[collection][kind].sizes).map(([size, entry]) => [
      size,
      entry.price,
    ]),
  ) as Readonly<Record<string, number>>;

// Base prices, used by the catalogue overview ("from …").
export const collarPrices = sizePrices("base", "collar");
export const harnessPrices = sizePrices("base", "harness");
export const leashPrices = sizePrices("base", "leash");

export type ElegantColourId = keyof typeof products.elegant.collar.colours;
export const elegantColourIds = Object.keys(
  products.elegant.collar.colours,
) as ElegantColourId[];

export interface ProductVariant {
  collection: Collection;
  kind: ProductKind;
  colour: string;
  size: string;
}

export interface CartItem extends ProductVariant {
  id: string;
  qty: number;
}

export function variantColours(
  collection: Collection,
  kind: ProductKind,
): readonly string[] {
  return Object.keys(products[collection][kind].colours);
}

export function variantPrices(
  collection: Collection,
  kind: ProductKind,
): Readonly<Record<string, number>> {
  return sizePrices(collection, kind);
}

/** The sizes a colour is made in, in the order of the products file. */
export function variantSizes({
  collection,
  kind,
  colour,
}: Omit<ProductVariant, "size">): readonly string[] {
  const product: Product = products[collection][kind];
  const sizes = Object.keys(product.sizes);
  const made = product.sizesByColour?.[colour];
  return made ? sizes.filter((size) => made.includes(size)) : sizes;
}

export function isProductVariant(value: unknown): value is ProductVariant {
  if (!value || typeof value !== "object") return false;
  const variant = value as Partial<ProductVariant>;
  const { collection, kind, colour, size } = variant;
  return (
    (collection === "base" || collection === "elegant") &&
    (kind === "collar" || kind === "leash" || kind === "harness") &&
    typeof colour === "string" &&
    typeof size === "string" &&
    variantColours(collection, kind).includes(colour) &&
    variantSizes({ collection, kind, colour }).includes(size)
  );
}

export function variantKey({ collection, kind, colour, size }: ProductVariant) {
  return `${collection}/${kind}/${colour}/${size}`;
}

export function itemPrice(variant: ProductVariant) {
  return variantPrices(variant.collection, variant.kind)[variant.size];
}

export const PAIR_DISCOUNT = 0.05;
export const TRIO_DISCOUNT = 0.1;

function priceCollection(items: CartItem[], collection: Collection) {
  const remaining = new Map(items.map((item) => [item.id, item.qty]));
  const discounts: Record<string, number> = {};
  const byPrice = (a: CartItem, b: CartItem) =>
    itemPrice(b) - itemPrice(a) || a.id.localeCompare(b.id);
  const byKind = (kind: ProductKind) =>
    items.filter((item) => item.kind === kind).sort(byPrice);
  const leashes = byKind("leash");
  const collars = byKind("collar");
  const harnesses = byKind("harness");
  const count = (group: CartItem[]) =>
    group.reduce((sum, item) => sum + remaining.get(item.id)!, 0);
  const groupsByItemId: Record<string, { qty: number; unitAmount: number }[]> =
    {};
  /** One discounted set: the unit of each item it was built from. */
  const sets: CartSet[] = [];
  /** Returns the item id of every unit taken, in allocation order. */
  const allocate = (group: CartItem[], units: number, rate: number) => {
    const taken: string[] = [];
    let left = units;
    for (const item of group) {
      if (!left) break;
      const available = remaining.get(item.id)!;
      const quantity = Math.min(left, available);

      discounts[item.id] =
        (discounts[item.id] ?? 0) +
        Math.round(itemPrice(item) * rate) * quantity;
      remaining.set(item.id, available - quantity);
      left -= quantity;
      const discountPerUnit = Math.round(itemPrice(item) * rate);

      if (quantity > 0) {
        (groupsByItemId[item.id] ??= []).push({
          qty: quantity,
          unitAmount: itemPrice(item) - discountPerUnit,
        });
      }
      for (let unit = 0; unit < quantity; unit++) taken.push(item.id);
    }
    return taken;
  };
  /** The n-th unit taken from each group forms the n-th set. */
  const recordSets = (units: string[][], rate: number) => {
    for (let index = 0; index < (units[0]?.length ?? 0); index++)
      sets.push({ rate, ids: units.map((group) => group[index]) });
  };
  const trios = Math.min(count(leashes), count(collars), count(harnesses));
  recordSets(
    [leashes, collars, harnesses].map((group) =>
      allocate(group, trios, TRIO_DISCOUNT),
    ),
    TRIO_DISCOUNT,
  );
  const accessories =
    collection === "elegant"
      ? collars
      : [...collars, ...harnesses].sort(byPrice);
  const pairs = Math.min(count(leashes), count(accessories));
  recordSets(
    [
      allocate(leashes, pairs, PAIR_DISCOUNT),
      allocate(accessories, pairs, PAIR_DISCOUNT),
    ],
    PAIR_DISCOUNT,
  );
  for (const item of items) {
    const qty = remaining.get(item.id) ?? 0;
    if (qty > 0) {
      (groupsByItemId[item.id] ??= []).push({
        qty,
        unitAmount: itemPrice(item),
      });
    }
  }
  return { discounts, trios, pairs, groupsByItemId, sets };
}

/** A set the discount was given for: its rate and one unit of each item. */
export interface CartSet {
  rate: number;
  ids: string[];
}

/** Allocate each unit once, within its own collection. */
export function calculateCart(items: CartItem[]) {
  const base = priceCollection(
    items.filter((item) => item.collection === "base"),
    "base",
  );
  const elegant = priceCollection(
    items.filter((item) => item.collection === "elegant"),
    "elegant",
  );
  const discounts = { ...base.discounts, ...elegant.discounts };
  const subtotal = items.reduce(
    (sum, item) => sum + itemPrice(item) * item.qty,
    0,
  );
  const discount = Object.values(discounts).reduce(
    (sum, value) => sum + value,
    0,
  );
  const total = subtotal - discount;
  const shipping = shippingFor(total);
  return {
    subtotal,
    discount,
    /** Items after discounts, without delivery. */
    total,
    shipping,
    /** Amount the customer pays: items after discounts plus delivery. */
    grandTotal: total + shipping,
    discounts,
    trios: base.trios + elegant.trios,
    pairs: base.pairs + elegant.pairs,
    groupsByItemId: { ...base.groupsByItemId, ...elegant.groupsByItemId },
    /** Which units make up each discounted set, trios before pairs. */
    sets: [...base.sets, ...elegant.sets],
  };
}
