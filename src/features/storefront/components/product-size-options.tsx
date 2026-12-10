"use client";

import { useState } from "react";
import type { ProductKind } from "@/domain/commerce/catalog";
import type { VariantOption } from "../lib/product-options";
import { useStorefront } from "../storefront-context";

export function ProductSizeOptions({
  kind,
  options,
  selected,
  onSelect,
  onOpenGuide,
}: {
  kind: ProductKind;
  options: readonly VariantOption[];
  selected: string;
  onSelect: (value: string) => void;
  /** Opens the fit guide; `pick` is how the guide chooses a size. */
  onOpenGuide: (pick: (value: string) => void) => void;
}) {
  const { t, centimetres, metres } = useStorefront((state) => ({
    t: state.t,
    centimetres: state.centimetres,
    metres: state.metres,
  }));
  const isLeash = kind === "leash";
  const label = t(isLeash ? "lengthLabel" : "sizeOnly");
  // The size the fit guide just chose glows once behind the closing guide,
  // so the shopper sees what changed. Cleared when the glow ends.
  const [fromGuide, setFromGuide] = useState<string | null>(null);
  const pickFromGuide = (value: string) => {
    onSelect(value);
    setFromGuide(value);
  };

  return (
    <fieldset className="variant-group">
      <legend className="sr-only">{label}</legend>
      <div className="variant-label-row">
        <span aria-hidden="true">{label}</span>
        <button
          className="text-button size-help"
          type="button"
          onClick={() => onOpenGuide(pickFromGuide)}
        >
          {t(isLeash ? "sizeGuideLabel" : "fitGuideLabel")}
        </button>
      </div>
      <div
        className="size-options"
        style={{
          gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
        }}
      >
        {options.map(({ value, label: sizeLabel, detail, soldOut }) => {
          // A length reads in the shopper's language: 1.5 m, 1,5 м.
          const shown = isLeash ? metres(value) : sizeLabel;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={selected === value}
              data-sold-out={soldOut || undefined}
              data-from-guide={fromGuide === value || undefined}
              aria-label={soldOut ? `${shown} · ${t("outOfStock")}` : undefined}
              onClick={() => onSelect(value)}
              onAnimationEnd={() => setFromGuide(null)}
            >
              <span>{shown}</span>
              <small>
                {soldOut
                  ? t("outOfStock")
                  : detail && centimetres(detail.replace(/ cm$/, ""))}
              </small>
            </button>
          );
        })}
      </div>
      {kind === "harness" && (
        <p className="field-hint">{t("harnessMeasureHint")}</p>
      )}
    </fieldset>
  );
}
