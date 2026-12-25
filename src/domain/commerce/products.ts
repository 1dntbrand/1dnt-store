// Every product of the store: its colours, sizes, prices and whether each
// can be bought. This is the file to edit to change a price or to mark
// something sold out; the storefront, the cart, checkout and the server all
// read it.
//
// How to change it:
// - Prices are in grosze and include VAT: 15000 = 150,00 zł.
// - `inStock: false` on a product, a colour or a size shows it as sold out.
//   It stays on the site, cannot be bought, and shoppers can ask to be told
//   when it is back. Set it to `true` again to sell it.
// - To sell out one size of one colour only, add "colour/size" to `soldOut`,
//   e.g. "khaki/M" or, for a leash, "khaki/2.5".
// - A colour that is made in some sizes only is listed in `sizesByColour`.
//   Its other sizes are not on the site at all, not even as sold out.
// - The order of colours and sizes here is the order on the site.
// - A new colour or size needs more than this file: its name in all four
//   languages (src/features/storefront/data/messages.json, and for Elegant
//   src/features/storefront/data/elegant-products.ts) and its photos
//   (src/features/storefront/data/product-photos.ts).
//
// After editing, run `npm run check` and `npm test`.

type Size = { price: number; inStock: boolean };

export type Product = {
  inStock: boolean;
  /** Colour id → can be bought in this colour. */
  colours: Record<string, boolean>;
  /** Size (or leash length in metres) → price and whether it can be bought. */
  sizes: Record<string, Size>;
  /** Single sold-out variants, "colour/size". */
  soldOut: readonly string[];
  /** Colour id → the only sizes it is made in. Other colours: every size. */
  sizesByColour?: Record<string, readonly string[]>;
};

export const products = {
  base: {
    collar: {
      inStock: true,
      colours: { black: true, khaki: true, orange: true },
      sizes: {
        S: { price: 15000, inStock: true },
        M: { price: 17000, inStock: true },
        L: { price: 19000, inStock: true },
      },
      soldOut: [],
    },
    leash: {
      inStock: true,
      colours: {
        black: true,
        khaki: true,
        orange: true,
        "khaki-orange": true,
        "black-orange": true,
      },
      sizes: {
        "1.5": { price: 13000, inStock: true },
        "2.5": { price: 19000, inStock: true },
      },
      soldOut: [],
      sizesByColour: { "khaki-orange": ["2.5"], "black-orange": ["2.5"] },
    },
    harness: {
      inStock: true,
      colours: {
        black: true,
        khaki: true,
        orange: true,
        "khaki-orange": true,
        "black-orange": true,
      },
      sizes: {
        S: { price: 23000, inStock: true },
        M: { price: 25000, inStock: true },
        L: { price: 31000, inStock: true },
      },
      soldOut: [],
    },
  },
  elegant: {
    collar: {
      inStock: true,
      colours: { "dark-brown": true, "coyote-brown": false },
      sizes: {
        S: { price: 15000, inStock: true },
        M: { price: 17000, inStock: true },
        L: { price: 19000, inStock: true },
      },
      soldOut: [],
    },
    leash: {
      inStock: true,
      colours: { "dark-brown": true, "coyote-brown": false },
      sizes: {
        "1.5": { price: 13000, inStock: true },
      },
      soldOut: [],
    },
    harness: {
      inStock: true,
      colours: { "dark-brown": true, "coyote-brown": false },
      sizes: {
        S: { price: 23000, inStock: true },
        M: { price: 25000, inStock: true },
        L: { price: 31000, inStock: true },
      },
      soldOut: [],
    },
  },
} as const satisfies Record<
  "base" | "elegant",
  Record<"collar" | "leash" | "harness", Product>
>;
