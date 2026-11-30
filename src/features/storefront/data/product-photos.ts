import type { ProductVariant } from "@/domain/commerce/catalog";

/**
 * Photos of each product, named after the shoot's files in
 * public/assets/products. The first photo leads the gallery and stands for
 * the product in the bag. A product with no photos here shows a "photo
 * coming soon" frame instead, so the gaps are plain to see on the site.
 *
 * Add new shoots with scripts/media/import-product-photos.mjs.
 */
const khakiOrange = ["dscf6361", "dscf6332", "dscf6316", "dscf6345"];

const photos: Partial<Record<string, readonly string[]>> = {
  "base/collar/black": [
    "dscf6561",
    "dscf6565",
    "dscf6415",
    "dscf6472",
    "dscf6569",
  ],
  "base/collar/khaki": [
    "dscf5779",
    "dscf5761",
    "dscf5719",
    "dscf5658",
    "dscf5784",
  ],
  "base/collar/orange": [
    "dscf6080",
    "dscf6022",
    "dscf6029",
    "dscf6064",
    "dscf6088",
  ],

  "base/leash/black/2.5": [
    "dscf6599",
    "dscf6537",
    "dscf6413",
    "dscf6431",
    "dscf6502",
  ],
  "base/leash/khaki/1.5": ["dscf5947", "dscf5861", "dscf5854"],
  "base/leash/khaki/2.5": [
    "dscf5947",
    "dscf5654",
    "dscf5795",
    "dscf5806",
    "dscf5810",
  ],
  "base/leash/orange/1.5": ["dscf6250", "dscf6195", "dscf6237", "dscf6103"],
  "base/leash/orange/2.5": [
    "dscf6250",
    "dscf5983",
    "dscf6006",
    "dscf6146",
    "dscf6129",
  ],
  "base/leash/khaki-orange/1.5": khakiOrange,
  "base/leash/khaki-orange/2.5": khakiOrange,

  "base/harness/black": [
    "dscf6630",
    "dscf6611",
    "dscf6592",
    "dscf6647",
    "dscf6625",
  ],
  "base/harness/khaki": [
    "dscf5918",
    "dscf5921",
    "dscf5823",
    "dscf5909",
    "dscf5929",
  ],
  "base/harness/orange": ["dscf6270", "dscf6237", "dscf6258"],
  "base/harness/khaki-orange": ["dscf6332", "dscf6361", "dscf6345", "dscf6316"],
};

/** Shot in landscape: shown whole, since filling a portrait frame would cut the dog out. */
const landscape = new Set(["dscf5761", "dscf5823", "dscf5854", "dscf6195"]);

export interface ProductPhoto {
  src: string;
  landscape: boolean;
}

/** Leashes differ in photos by length; the other pieces only by colour. */
export function variantPhotos({
  collection,
  kind,
  colour,
  size,
}: ProductVariant): ProductPhoto[] {
  const key = [collection, kind, colour, kind === "leash" ? size : null]
    .filter(Boolean)
    .join("/");
  return (photos[key] ?? []).map((name) => ({
    src: `/assets/products/${name}.webp`,
    landscape: landscape.has(name),
  }));
}

/** The photo that stands for a product in the bag, or none yet. */
export function variantPhoto(variant: ProductVariant): string | undefined {
  return variantPhotos(variant)[0]?.src;
}
