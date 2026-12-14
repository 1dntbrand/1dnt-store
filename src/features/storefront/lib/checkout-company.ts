import {
  companyNameMaxLength,
  companyPostalCityMaxLength,
  companyStreetMaxLength,
  compactNip,
  isCompanyText,
  nipInputMaxLength,
  parseNip,
  parsePostalCity,
  type CompanyDetails,
} from "@/domain/commerce/company";

// The company fields of the checkout, shown when the shopper buys as a
// company, and their checks. The rules are the server's own
// (src/domain/commerce/company.ts).

export type BuyerType = "person" | "company";

export type CompanyField =
  "nip" | "companyName" | "companyStreet" | "companyPostalCity";
export type CompanyValues = Record<CompanyField, string>;

export const emptyCompanyValues: CompanyValues = {
  nip: "",
  companyName: "",
  companyStreet: "",
  companyPostalCity: "",
};

/** In the order the shopper fills them: NIP and name, then the address. */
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
  {
    name: "companyName",
    autocomplete: "billing organization",
    maxLength: companyNameMaxLength,
  },
  {
    name: "companyStreet",
    autocomplete: "billing address-line1",
    maxLength: companyStreetMaxLength,
  },
  {
    // Postcode and town share one line, as on the invoice: no single
    // autofill token covers both.
    name: "companyPostalCity",
    autocomplete: "off",
    maxLength: companyPostalCityMaxLength,
  },
];

/** Whether a company field blocks the order. */
export function isCompanyFieldInvalid(
  name: CompanyField,
  values: CompanyValues,
): boolean {
  const value = values[name];
  if (!value.trim()) return true;
  switch (name) {
    case "nip":
      return parseNip(value) === null;
    case "companyName":
      return !isCompanyText(value, companyNameMaxLength);
    case "companyStreet":
      return !isCompanyText(value, companyStreetMaxLength);
    case "companyPostalCity":
      return parsePostalCity(value) === null;
  }
}

/** Which message explains a company field's error. */
export function companyErrorText(name: CompanyField, values: CompanyValues) {
  const value = values[name];
  if (!value.trim()) return "requiredField";
  switch (name) {
    case "nip":
      // Ten digits that do not add up are a typo, not a short number.
      return /^\d{10}$/.test(compactNip(value)) ? "nipChecksum" : "validNip";
    case "companyPostalCity":
      return "validPostalCity";
    default:
      return "validCompanyText";
  }
}

/**
 * What the form sends for the company: tidied the way the server stores it
 * when the fields are valid, as typed otherwise (the request key still
 * tells two different companies apart).
 */
export function companyDetails(values: CompanyValues): CompanyDetails {
  return {
    nip: parseNip(values.nip) ?? values.nip,
    name: values.companyName.trim(),
    street: values.companyStreet.trim(),
    postalCity:
      parsePostalCity(values.companyPostalCity) ?? values.companyPostalCity,
  };
}
