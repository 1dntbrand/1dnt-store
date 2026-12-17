import {
  compactNip,
  nipInputMaxLength,
  parseNip,
  type CompanyDetails,
} from "@/domain/commerce/company";

// The company field of the checkout, shown when the shopper buys as a
// company, and its check. The rules are the server's own
// (src/domain/commerce/company.ts). Only the NIP: the seller takes the
// name and address from the REGON register by it.

/**
 * Whether the checkout offers to buy as a company and asks for its NIP.
 * Off for now, by the owner's decision (17 December 2026). The server, the
 * orders sheet and Telegram still understand a NIP, so this alone brings the
 * fields back; the store texts then need the "Firma" choice again (terms,
 * privacy, browser storage, the invoice FAQ), with a new TERMS_VERSION.
 */
export const companyPurchases: boolean = false;

export type BuyerType = "person" | "company";

export type CompanyField = "nip";
export type CompanyValues = Record<CompanyField, string>;

export const emptyCompanyValues: CompanyValues = { nip: "" };

export const companyFields: {
  name: CompanyField;
  autocomplete: string;
  inputMode?: "numeric";
  maxLength: number;
}[] = [
  {
    name: "nip",
    // No token names a tax number; "off" keeps an unrelated value out.
    autocomplete: "off",
    inputMode: "numeric",
    maxLength: nipInputMaxLength,
  },
];

/** Whether a company field blocks the order. */
export function isCompanyFieldInvalid(
  name: CompanyField,
  values: CompanyValues,
): boolean {
  return parseNip(values[name]) === null;
}

/** Which message explains a company field's error. */
export function companyErrorText(name: CompanyField, values: CompanyValues) {
  const value = values[name];
  if (!value.trim()) return "requiredField";
  // Ten digits that do not add up are a typo, not a short number.
  return /^\d{10}$/.test(compactNip(value)) ? "nipChecksum" : "validNip";
}

/**
 * What the form sends for the company: the NIP as ten digits when it is
 * valid, as typed otherwise (the request key still tells two different
 * companies apart).
 */
export function companyDetails(values: CompanyValues): CompanyDetails {
  return { nip: parseNip(values.nip) ?? values.nip };
}
