import { CartItem, itemPrice } from "@/domain/commerce/catalog";
import type { CompanyDetails } from "@/domain/commerce/company";
import { TERMS_VERSION } from "@/domain/commerce/terms";
import { type parseCheckoutInput } from "./checkout-input";

import messages from "@/features/storefront/data/messages.json";
import {
  productTitleKey,
  variantChoiceSummary,
} from "@/features/storefront/lib/product-options";

type ParsedCheckout = Extract<
  ReturnType<typeof parseCheckoutInput>,
  { ok: true }
>["value"];

type OrderLine = {
  title: string;
  /** Colour and size in the shopper's language, as the bag shows them. */
  variant: string;
  unitPrice: number;
  discount: number;
  lineTotal: number;
  priceGroups: { qty: number; unitAmount: number }[];
} & CartItem;

type BuildOrderSnapshotInput = {
  checkout: ParsedCheckout;
  pickupPoint: {
    id: string;
    country: "PL";
    // InPost point type, e.g. "parcel_locker" or "pop".
    type: string;
    address: string;
  };
  orderId: string;
  createdAt: string; // ISO-строка
};

export type OrderSnapshot = {
  orderId: string;
  items: OrderLine[];
  total: number;
  language: string;
  createdAt: string;
  attemptId: string;
  currency: "PLN";
  shippingAmount: number;
  // Initial states at creation. After that, Postgres is the source of truth.
  paymentStatus: "pending";
  fulfillmentStatus: "new";
  contact: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    /**
     * The company a VAT invoice is made out to, when the shopper buys as
     * one. Kept inside the contact on purpose: it is forgotten with the
     * contact (forgetOldContacts), as the NIP of a sole trader is
     * personal data too. The invoice itself lives in the seller's books.
     */
    company?: CompanyDetails;
  };
  pickupPoint: {
    id: string;
    country: "PL";
    // InPost point type, e.g. "parcel_locker" or "pop".
    type: string;
    address: string;
  };
  pricing: {
    subtotal: number;
    discount: number;
    shipping: number;
    total: number;
  };
  /** The store terms the shopper accepted with this order. */
  terms: {
    version: string;
    acceptedAt: string;
  };
};

const dictionary: Record<
  string,
  Partial<Record<ParsedCheckout["language"], string>>
> = messages;

const translate = (key: string, language: string) =>
  dictionary[key]?.[language as ParsedCheckout["language"]] ??
  dictionary[key]?.en ??
  key;

/**
 * The chosen pickup point as the payment page shows it above the pay button:
 * Stripe has no field for it, and the shopper should see where the parcel
 * goes before paying.
 */
export const pickupNotice = (snapshot: OrderSnapshot): string =>
  translate("stripePickupNotice", snapshot.language)
    .replace("{point}", snapshot.pickupPoint.id)
    .replace("{address}", snapshot.pickupPoint.address);

/**
 * Who the VAT invoice is made out to, shown with the pickup point above the
 * pay button, so a company buyer checks the NIP before paying; null when
 * the shopper buys for themselves.
 */
export const invoiceNotice = (snapshot: OrderSnapshot): string | null => {
  const company = snapshot.contact.company;
  if (!company) return null;
  // Functions, not strings: a "$&" in a typed name stays as typed.
  return translate("stripeInvoiceNotice", snapshot.language)
    .replace("{company}", () => company.name)
    .replace("{nip}", () => company.nip);
};

/** "Set discounts" in the shopper's language: the bag's own label, so the
 * payment page names the discount the way the bag does. */
export const setDiscountLabel = (snapshot: OrderSnapshot): string =>
  translate("setDiscounts", snapshot.language);

export const buildOrderSnapshot = (
  input: BuildOrderSnapshotInput,
): OrderSnapshot => {
  const { checkout } = input;

  const items = checkout.items.map((item): OrderLine => {
    const unitPrice = itemPrice(item);
    const discount = checkout.pricing.discounts[item.id] ?? 0;
    const lineTotal = unitPrice * item.qty - discount;

    const title = translate(productTitleKey(item), checkout.language);
    const variant = variantChoiceSummary(
      item.colour,
      item.size,
      (key) => translate(key, checkout.language),
      checkout.language,
    );

    return {
      ...item,
      title,
      variant,
      unitPrice,
      discount,
      lineTotal,
      priceGroups: (checkout.pricing.groupsByItemId[item.id] ?? []).map(
        (group) => ({ ...group }),
      ),
    };
  });

  return {
    orderId: input.orderId,
    items,
    total: checkout.pricing.grandTotal,
    language: checkout.language,
    createdAt: input.createdAt,
    contact: {
      firstName: checkout.contact.firstName,
      lastName: checkout.contact.lastName,
      email: checkout.contact.email,
      phone: checkout.contact.phone,
      ...(checkout.contact.company
        ? { company: { ...checkout.contact.company } }
        : {}),
    },
    pickupPoint: { ...input.pickupPoint },
    pricing: {
      subtotal: checkout.pricing.subtotal,
      discount: checkout.pricing.discount,
      shipping: checkout.pricing.shipping,
      total: checkout.pricing.grandTotal,
    },
    terms: { version: TERMS_VERSION, acceptedAt: input.createdAt },
    attemptId: input.checkout.attemptId,
    currency: "PLN",
    shippingAmount: checkout.pricing.shipping,
    paymentStatus: "pending",
    fulfillmentStatus: "new",
  };
};
