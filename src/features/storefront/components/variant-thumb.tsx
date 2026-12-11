import Image from "next/image";
import type { ProductVariant } from "@/domain/commerce/catalog";
import { variantPhoto } from "../data/product-photos";
import { blurProps } from "../lib/image-placeholder";

/**
 * A product's lead photo in a small square: the bag, the set builder, the
 * added-to-bag toast. Without a photo yet it shows an empty frame.
 * `steady` is for a photo that may pass from one place to another: it is
 * drawn at once, without a flash of the blurred placeholder.
 */
export function VariantThumb({
  variant,
  sizes,
  steady = false,
}: {
  variant: ProductVariant;
  sizes: string;
  steady?: boolean;
}) {
  const src = variantPhoto(variant);
  if (!src) return <span className="photo-missing" aria-hidden="true" />;
  const loading = steady
    ? ({ loading: "eager", decoding: "sync" } as const)
    : blurProps(src);
  return <Image src={src} alt="" fill sizes={sizes} {...loading} />;
}
