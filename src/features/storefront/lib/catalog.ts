import { isProductVariant, type CartItem } from "@/domain/commerce/catalog";
import { cartLineLimit } from "@/domain/commerce/availability";

export const languages = ["en", "pl", "ru", "uk"] as const;
export type Language = (typeof languages)[number];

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
