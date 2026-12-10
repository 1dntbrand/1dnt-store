"use client";
import { useStorefront } from "../storefront-context";
import type { ProductKind } from "@/domain/commerce/catalog";
import { variantPhotos } from "../data/product-photos";
import { productOptions } from "../lib/product-options";
import { MediaGallery } from "./media-gallery";

export function ProductGallery({ kind }: { kind: ProductKind }) {
  const config = productOptions[kind];
  const { colour, size, view, setView, t } = useStorefront((state) => ({
    colour: state.fields[config.colourField],
    size: state.fields[config.sizeField],
    view: state.views[kind],
    setView: state.setView,
    t: state.t,
  }));
  const title = t(config.titleKey);
  // Leash photos differ by length, so the length is part of the name.
  const parts = [title, t(colour), kind === "leash" ? `${size} m` : null];
  const name = parts.filter(Boolean).join(" · ");
  const photos = variantPhotos({
    collection: "base",
    kind,
    colour,
    size,
  }).map((src, index) => ({
    src,
    // Alt text is read aloud, where commas give the pauses.
    alt: [...parts, `${t("galleryPhoto")} ${index + 1}`]
      .filter(Boolean)
      .join(", "),
    label: `${t("galleryPhoto")} ${index + 1}`,
  }));
  return (
    <MediaGallery
      className={`product-gallery ${kind}-gallery`}
      photos={photos}
      missing={name}
      index={view}
      onIndexChange={(index) => setView(kind, index)}
      sizes="(max-width: 800px) calc(100vw - 40px), 48vw"
    />
  );
}
