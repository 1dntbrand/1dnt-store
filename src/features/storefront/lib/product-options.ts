import {
  elegantProducts,
  elegantColours,
  type ElegantColour,
} from "../data/elegant-products";
import { collarMeasurements, harnessMeasurements } from "../data/measurements";
import type { FieldName } from "./storage";
import { variantLimit } from "@/domain/commerce/availability";
import {
  variantColours,
  variantSizes,
  type ProductKind,
  type ProductVariant,
} from "@/domain/commerce/catalog";

export interface VariantOption {
  value: string;
  label: string;
  detail?: string;
  /** Message key: how a leash of this length is worn. */
  useKey?: string;
  /** Out of stock in the chosen colour. */
  soldOut?: boolean;
}
interface ProductConfiguration {
  category: string;
  titleKey: string;
  colourField: FieldName;
  sizeField: FieldName;
  colours: readonly string[];
  sizes: VariantOption[];
}
export const productOptions: Record<ProductKind, ProductConfiguration> = {
  collar: {
    category: "collars",
    titleKey: "productCollar",
    colourField: "collarColour",
    sizeField: "collarProductSize",
    colours: variantColours("base", "collar"),
    sizes: collarMeasurements.map((item) => ({
      value: item.size,
      label: item.size,
      detail: `${item.neck} cm`,
    })),
  },
  leash: {
    category: "leashes",
    titleKey: "productLeash",
    colourField: "leashColour",
    sizeField: "length",
    colours: variantColours("base", "leash"),
    sizes: [
      { value: "1.5", label: "1.5 m", useKey: "handHeldOnly" },
      { value: "2.5", label: "2.5 m", useKey: "convertibleUse" },
    ],
  },
  harness: {
    category: "harnesses",
    titleKey: "productHarness",
    colourField: "harnessColour",
    sizeField: "harnessSize",
    colours: variantColours("base", "harness"),
    sizes: harnessMeasurements.map((item) => ({
      value: item.size,
      label: item.size,
      detail: `${item.neck} / ${item.chest} cm`,
    })),
  },
};
export const swatchColours: Record<string, string> = {
  black: "#252622",
  khaki: "#6d7357",
  orange: "#dc6b2f",
  "khaki-orange": "linear-gradient(135deg,#6d7357 50%,#dc6b2f 50%)",
  "black-orange": "linear-gradient(135deg,#252622 50%,#dc6b2f 50%)",
};

export function productTitleKey({ collection, kind }: ProductVariant) {
  return collection === "base"
    ? productOptions[kind].titleKey
    : elegantProducts.find((product) => product.kind === kind)!.titleKey;
}

export function variantColourLabel(colour: string, t: (key: string) => string) {
  return elegantColours[colour as ElegantColour]?.label ?? t(colour);
}

/** A colour's swatch fill, in either collection. */
export function swatchFill(colour: string) {
  return (
    elegantColours[colour as ElegantColour]?.swatch ?? swatchColours[colour]
  );
}

/**
 * The colour and size a shopper chose, as the bag shows them: "Onyx Black ·
 * 1,5 m", "Military Olive · S". Shared with the order snapshot, so the
 * payment page reads the same as the bag.
 */
export function variantChoiceSummary(
  colour: string,
  size: string,
  t: (key: string) => string,
  language: string,
) {
  const length = size.includes(".")
    ? `${size.replace(".", language === "en" ? "." : ",")} ${t("mUnit")}`
    : size;
  return `${variantColourLabel(colour, t)} · ${length}`;
}

/** The sizes the variant's colour is made in. */
export function variantSizeOptions(variant: Omit<ProductVariant, "size">) {
  const made = variantSizes(variant);
  return productOptions[variant.kind].sizes.filter(({ value }) =>
    made.includes(value),
  );
}

export function productBundleId({
  collection,
  kind,
}: Pick<ProductVariant, "collection" | "kind">) {
  return `bundle-${collection}-${kind}`;
}

/**
 * Marks the sizes that are out of stock in the variant's colour. When the
 * whole colour is gone the sizes stay unmarked: the colour is what to change,
 * and repeating "out of stock" on every size would only add noise.
 */
export function withStock(
  options: readonly VariantOption[],
  variant: ProductVariant,
): VariantOption[] {
  const marked = options.map((option) => ({
    ...option,
    soldOut: variantLimit({ ...variant, size: option.value }) === 0,
  }));
  return marked.every((option) => option.soldOut) ? [...options] : marked;
}

/** A colour is sold out when none of its sizes can be ordered. */
export function colourSoldOut(variant: ProductVariant) {
  return variantSizeOptions(variant).every(
    ({ value }) => variantLimit({ ...variant, size: value }) === 0,
  );
}
