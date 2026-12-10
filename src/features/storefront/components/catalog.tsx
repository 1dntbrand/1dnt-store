"use client";
import { BrandText } from "./brand-text";
import { useRef } from "react";
import { useFadeOnChange } from "../lib/fade-on-change";

import Image from "next/image";
import { blurProps } from "../lib/image-placeholder";

import { useStorefront } from "../storefront-context";
import {
  collarPrices,
  leashPrices,
  harnessPrices,
} from "@/domain/commerce/catalog";
import { ProductDetail } from "./product-detail";
import { CollectionSwitch } from "./collection-switch";
import { useTabIndicator } from "../lib/use-tab-indicator";
import { isPlainClick, showCategory } from "../lib/category-nav";
import type { Category } from "../lib/storage";

/* Upright shots that fit the 4:5 frame whole, one per colour family. */
const categoryImageSizes =
  "(max-width: 540px) 96px, (max-width: 1480px) 31vw, 424px";

/* One card per category in the overview, with the lowest price. */
const categoryPreviews = [
  {
    category: "collars",
    label: "cat_collars",
    src: "/assets/products/dscf6080.webp",
    prices: collarPrices,
  },
  {
    category: "leashes",
    label: "cat_leashes",
    src: "/assets/products/dscf5947.webp",
    prices: leashPrices,
  },
  {
    category: "harnesses",
    label: "cat_harnesses",
    src: "/assets/products/dscf6630.webp",
    prices: harnessPrices,
  },
] as const satisfies readonly {
  category: Category;
  label: string;
  src: string;
  prices: Readonly<Record<string, number>>;
}[];

const baseCategories = [
  ["all", "allCategories"],
  ["collars", "cat_collars"],
  ["leashes", "cat_leashes"],
  ["harnesses", "cat_harnesses"],
] as const satisfies readonly (readonly [Category, string])[];

export function Catalog() {
  const { t, current, money, setCategory } = useStorefront((state) => ({
    t: state.t,
    current: state.categories.base,
    money: state.money,
    setCategory: state.setCategory,
  }));
  const overviewRef = useRef<HTMLDivElement>(null);
  useFadeOnChange(overviewRef, current, current === "all");
  const filters = useTabIndicator<HTMLElement>(
    '[aria-current="page"]',
    current,
  );
  return (
    <section className="section catalog-section" id="collection">
      <CollectionSwitch active="base" />
      <div className="catalog-heading">
        <h2>
          <BrandText>{t("collectionTitle")}</BrandText>
        </h2>
        <p className="catalog-offer">{t("catalogSetOffer")}</p>
      </div>
      <nav
        ref={filters}
        className="catalog-filters"
        aria-label={t("catalogCategories")}
      >
        {baseCategories.map(([category, label]) => (
          <a
            key={category}
            href={`#collection/${category}`}
            aria-current={current === category ? "page" : undefined}
            onClick={(event) => {
              if (!isPlainClick(event)) return;
              event.preventDefault();
              showCategory(setCategory, "base", category);
            }}
          >
            {t(label)}
          </a>
        ))}
      </nav>
      <div
        ref={overviewRef}
        id="catalog-all"
        className="catalog-pane"
        hidden={current !== "all"}
      >
        <div className="catalog-overview">
          {categoryPreviews.map(({ category, label, src, prices }) => (
            <a
              key={category}
              className="catalog-preview"
              href={`#collection/${category}`}
              onClick={(event) => {
                if (!isPlainClick(event)) return;
                event.preventDefault();
                // The product opens where the overview was; nothing scrolls.
                showCategory(setCategory, "base", category);
              }}
            >
              <span className="catalog-preview-media">
                <Image
                  src={src}
                  {...blurProps(src)}
                  alt=""
                  loading="lazy"
                  width={1333}
                  height={2000}
                  sizes={categoryImageSizes}
                />
              </span>
              <div>
                <h3>{t(label)}</h3>
                <p className="catalog-start-price">
                  {t("priceFrom")} {money(Math.min(...Object.values(prices)))}
                </p>
              </div>
            </a>
          ))}
        </div>
      </div>
      <ProductDetail kind="collar" />
      <ProductDetail kind="leash" />
      <ProductDetail kind="harness" />
    </section>
  );
}
