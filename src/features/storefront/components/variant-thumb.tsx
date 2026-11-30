import Image from "next/image";
import type { ProductVariant } from "@/domain/commerce/catalog";
import { variantPhoto } from "../data/product-photos";
import { blurProps } from "../lib/image-placeholder";

/**
 * A product's lead photo in a small square: the bag, the set builder, the
 * added-to-bag toast. Without a photo yet it shows an empty frame.
 */
export function VariantThumb({
  variant,
  sizes,
}: {
  variant: ProductVariant;
  sizes: string;
}) {
  const src = variantPhoto(variant);
  if (!src) return <span className="photo-missing" aria-hidden="true" />;
  return <Image src={src} alt="" fill sizes={sizes} {...blurProps(src)} />;
}
