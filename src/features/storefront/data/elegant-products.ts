import type { ProductKind, elegantColourIds } from "@/domain/commerce/catalog";

export const elegantColours = {
  "dark-brown": { label: "Dark Brown", swatch: "#43291e" },
  "coyote-brown": { label: "Coyote Brown", swatch: "#8a795d" },
} as const satisfies Record<ElegantColour, { label: string; swatch: string }>;

export type ElegantColour = (typeof elegantColourIds)[number];

type ElegantProductConfig = {
  kind: ProductKind;
  category: string;
  categoryKey: string;
  titleKey: string;
};

export const elegantProducts = [
  {
    kind: "collar",
    category: "collars",
    categoryKey: "cat_collars",
    titleKey: "elegantCollars",
  },
  {
    kind: "leash",
    category: "leashes",
    categoryKey: "cat_leashes",
    titleKey: "elegantLeash",
  },
  {
    kind: "harness",
    category: "harnesses",
    categoryKey: "cat_harnesses",
    titleKey: "elegantHarnesses",
  },
] as const satisfies readonly ElegantProductConfig[];

export type ElegantProduct = (typeof elegantProducts)[number];
