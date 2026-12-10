import { isProductVariant, type CartItem } from "@/domain/commerce/catalog";
import { cartLineLimit } from "@/domain/commerce/availability";

export const languages = ["en", "pl", "ru", "uk"] as const;
export type Language = (typeof languages)[number];

/** How the language switch shows each language: Ukrainian as UA, since
 * "UK" reads as the United Kingdom. The address keeps the code, /uk. */
export const languageMarks: Record<Language, string> = {
  en: "EN",
  pl: "PL",
  ru: "RU",
  uk: "UA",
};

/** Each language in its own words, for screen readers. */
export const languageNames: Record<Language, string> = {
  en: "English",
  pl: "Polski",
  ru: "Русский",
  uk: "Українська",
};

export function isCartItem(value: unknown): value is CartItem {
  if (!isProductVariant(value)) return false;
  const item = value as CartItem;
  return (
    typeof item.id === "string" &&
    Number.isInteger(item.qty) &&
    item.qty > 0 &&
    item.qty <= cartLineLimit
  );
}
