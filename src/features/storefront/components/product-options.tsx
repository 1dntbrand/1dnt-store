"use client";

import { useRef, useState } from "react";
import { MOTION } from "../lib/motion";
import { useFadeOnChange } from "../lib/fade-on-change";
import { useStorefront } from "../storefront-context";
import { BrandText } from "./brand-text";
import { CheckIcon } from "./icons";

/** Product name, price and the VAT/delivery note, shared by both collections. */
export function ProductHeading({
  title,
  price,
}: {
  title: string;
  price: string;
}) {
  const t = useStorefront((state) => state.t);
  return (
    <>
      <div className="product-heading">
        <h3>
          <BrandText>{title}</BrandText>
        </h3>
        <p className="product-price">{price}</p>
      </div>
      <p className="product-price-note">{t("vatShipping")}</p>
    </>
  );
}

export interface SwatchOption {
  value: string;
  label: string;
  /** Any CSS background: a colour or a two-tone gradient. */
  fill: string;
  /** Every size of this colour is out of stock. */
  soldOut?: boolean;
}

/** A colour name that changes settles in: brief, so a sweep never flickers. */
const NAME_IN: Keyframe[] = [{ opacity: 0.35 }, { opacity: 1 }];

/**
 * Colour choice as round swatches with the selected name beside the label.
 * Pointing at a swatch (mouse) or tabbing to it names that colour first.
 */
export function ColourSwatches({
  options,
  selected,
  onSelect,
}: {
  options: readonly SwatchOption[];
  selected: string;
  onSelect: (value: string) => void;
}) {
  const t = useStorefront((state) => state.t);
  const current = options.find((option) => option.value === selected);
  // The colour the shopper just picked: its check is drawn, once. A colour
  // selected on load or restored is not marked, so nothing replays.
  const [picked, setPicked] = useState<string | null>(null);
  // The colour under the mouse or the keyboard focus, named before it is
  // chosen. Touch has no hover, so a tap only chooses.
  const [previewed, setPreviewed] = useState<string | null>(null);
  const shown = options.find((option) => option.value === previewed) ?? current;
  const name = useRef<HTMLSpanElement>(null);
  useFadeOnChange(name, shown?.value, true, NAME_IN, MOTION.fast);
  return (
    <fieldset className="variant-group">
      <legend>
        {t("colourLabel")}{" "}
        {/* The eye follows the pointer; a screen reader hears the chosen
            colour, as before. */}
        <span
          ref={name}
          aria-hidden="true"
          data-sold-out={shown?.soldOut || undefined}
        >
          {shown?.label}
        </span>
        <span className="sr-only">{current?.label}</span>
      </legend>
      <div className="swatches">
        {options.map(({ value, label, fill, soldOut }) => (
          <button
            key={value}
            className="swatch"
            type="button"
            data-sold-out={soldOut || undefined}
            data-picked={picked === value || undefined}
            aria-label={soldOut ? `${label} · ${t("outOfStock")}` : label}
            aria-pressed={selected === value}
            onClick={() => {
              if (value !== selected) setPicked(value);
              onSelect(value);
            }}
            // Drawn: the mark goes, so a hidden pane shown again does not
            // draw it a second time.
            onAnimationEnd={() => setPicked(null)}
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse") setPreviewed(value);
            }}
            onPointerLeave={(event) => {
              if (event.pointerType === "mouse") setPreviewed(null);
            }}
            onFocus={(event) => {
              if (event.currentTarget.matches(":focus-visible"))
                setPreviewed(value);
            }}
            onBlur={() => setPreviewed(null)}
          >
            <span style={{ background: fill }} />
            {selected === value && (
              <span className="swatch-check" aria-hidden="true">
                <CheckIcon />
              </span>
            )}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
