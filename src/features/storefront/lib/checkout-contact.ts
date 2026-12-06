import type { parseContactPhone } from "@/domain/commerce/phone";
import { isContactEmail, isContactName } from "@/domain/commerce/contact";
import type { CountryCode } from "libphonenumber-js/max";

// The four contact fields of the checkout and their checks. The rules are
// the server's own (src/domain/commerce/contact.ts).

export type ContactField = "firstName" | "lastName" | "email" | "phone";
export type ContactValues = Record<ContactField, string>;

export const emptyContactValues: ContactValues = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
};

export const contactFields: {
  name: ContactField;
  type: string;
  autocomplete: string;
}[] = [
  { name: "firstName", type: "text", autocomplete: "given-name" },
  { name: "lastName", type: "text", autocomplete: "family-name" },
  { name: "email", type: "email", autocomplete: "email" },
  { name: "phone", type: "tel", autocomplete: "tel" },
];

type ParsedPhone = ReturnType<typeof parseContactPhone>;

/** Whether a field blocks the order; phone is the parsed number. */
export function isContactFieldInvalid(
  name: ContactField,
  values: ContactValues,
  phone: ParsedPhone,
  phoneCountry: CountryCode,
): boolean {
  const value = values[name];
  if (!value.trim()) return true;
  if (name === "email") return !isContactEmail(value);
  if (name === "phone") return phone?.country !== phoneCountry;
  return !isContactName(value);
}

/** Which message explains a text field's error (the phone has its own). */
export function contactErrorText(name: ContactField, values: ContactValues) {
  if (!values[name].trim()) return "requiredField";
  if (name === "email") return "validEmail";
  return "validName";
}
