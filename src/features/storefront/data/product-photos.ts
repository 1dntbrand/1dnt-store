import type { ProductVariant } from "@/domain/commerce/catalog";

/**
 * Photos of each product, named after the shoot's files in
 * public/assets/products. The first photo leads the gallery and stands for
 * the product in the bag. A product with no photos here shows a "photo
 * coming soon" frame instead, so the gaps are plain to see on the site.
 *
 * Studio shots and photos from a walk take turns: a close-up of the leash
 * first, then the leash in use, then the whole leash, and so on. Collars and
 * harnesses open on the dog.
 *
 * Add new shoots with scripts/media/import-product-photos.mjs.
 */
const photos: Partial<Record<string, readonly string[]>> = {
  "base/collar/black": [
    "dscf6565",
    "dscf7589",
    "dscf6472",
    "dscf7577",
    "dscf6569",
    "dscf7595",
  ],
  "base/collar/khaki": [
    "dscf5779",
    "dscf7461",
    "dscf5719",
    "dscf7476",
    "dscf5761",
    "dscf5784",
  ],
  "base/collar/orange": [
    "dscf6080",
    "dscf7519",
    "dscf6022",
    "dscf7551",
    "dscf6029",
    "dscf7536",
  ],

  "base/leash/black/1.5": ["dscf7360", "dscf7321", "dscf7335"],
  "base/leash/black/2.5": [
    "dscf7078",
    "dscf6413",
    "dscf7044",
    "dscf6431",
    "dscf7071",
    "dscf6599",
    "dscf6502",
    "dscf6537",
  ],
  "base/leash/khaki/1.5": [
    "dscf7258",
    "dscf5947",
    "dscf7231",
    "dscf5861",
    "dscf5854",
  ],
  "base/leash/khaki/2.5": [
    "dscf7023",
    "dscf5947",
    "dscf6998",
    "dscf5654",
    "dscf7037",
    "dscf5810",
    "dscf5806",
  ],
  "base/leash/orange/1.5": [
    "dscf7307",
    "dscf6237",
    "dscf7273",
    "dscf6103",
    "dscf7291",
    "dscf6250",
  ],
  "base/leash/orange/2.5": [
    "dscf7157",
    "dscf6006",
    "dscf7101",
    "dscf5983",
    "dscf7127",
    "dscf6146",
    "dscf7134",
    "dscf6250",
    "dscf6129",
  ],
  "base/leash/khaki-orange/2.5": [
    "dscf6982",
    "dscf6361",
    "dscf6949",
    "dscf6316",
    "dscf6977",
  ],
  "base/leash/black-orange/2.5": ["dscf7187", "dscf7160", "dscf7197"],

  "base/harness/black": ["dscf6630", "dscf6611", "dscf6592", "dscf6647"],
  "base/harness/khaki": [
    "dscf5918",
    "dscf5921",
    "dscf5823",
    "dscf5909",
    "dscf5929",
  ],
  "base/harness/orange": ["dscf6270", "dscf6237"],
  "base/harness/khaki-orange": ["dscf6332", "dscf6345"],
};

/** Leashes differ in photos by length; the other pieces only by colour. */
export function variantPhotos({
  collection,
  kind,
  colour,
  size,
}: ProductVariant): string[] {
  const key = [collection, kind, colour, kind === "leash" ? size : null]
    .filter(Boolean)
    .join("/");
  return (photos[key] ?? []).map((name) => `/assets/products/${name}.webp`);
}

/** The photo that stands for a product in the bag, or none yet. */
export function variantPhoto(variant: ProductVariant): string | undefined {
  return variantPhotos(variant)[0];
}
