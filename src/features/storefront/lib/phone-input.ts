import {
  AsYouType,
  getCountries,
  getCountryCallingCode,
  parseIncompletePhoneNumber,
  type CountryCode,
} from "libphonenumber-js/max";
import { parseContactPhone } from "@/domain/commerce/phone";

// The checkout's phone field as it is typed. The text always carries the
// country code ("+48 512 345 678"); the country beside it follows the code,
// and picking a country puts its code in.

export type PhoneField = { value: string; country: CountryCode };

/** Several places share a code; until the number tells, the main one. */
export const sharedCodes: Record<string, CountryCode> = {
  "1": "US",
  "7": "RU",
  "39": "IT",
  "44": "GB",
  "47": "NO",
  "61": "AU",
  "212": "MA",
  "262": "RE",
  "290": "SH",
  "358": "FI",
  "590": "GP",
  "599": "CW",
};

const codeCountries = new Map<string, CountryCode>();
for (const country of getCountries()) {
  const code = getCountryCallingCode(country);
  codeCountries.set(code, sharedCodes[code] ?? country);
}

export const dialCode = (country: CountryCode) =>
  `+${getCountryCallingCode(country)}`;

/** Digits and the plus: what a number is, whatever spaces are in it. */
const significant = (text: string) => text.replace(/[^\d+]/g, "");

/** What a text holds: its country code and the number after it. */
function read(value: string) {
  const reader = new AsYouType();
  const text = reader.input(value);
  const code = reader.getCallingCode();
  return {
    text,
    code,
    country: reader.getCountry(),
    local: significant(value)
      .replace("+", "")
      .slice(code?.length ?? 0),
  };
}

/** Shows a number the way its country writes it, with the country it is of. */
function shown(value: string, current: CountryCode): PhoneField {
  const { text, code, country } = read(value);
  if (country) return { value: text, country };
  const keeps = !code || code === getCountryCallingCode(current);
  return {
    value: text,
    country: keeps ? current : (codeCountries.get(code) ?? current),
  };
}

/** A complete number however it is written, or undefined. */
function complete(text: string, country: CountryCode): PhoneField | undefined {
  const phone = parseContactPhone(text, country);
  return phone?.country
    ? { value: phone.formatInternational(), country: phone.country }
    : undefined;
}

/** The field after its text has been edited to `text`. */
export function editPhone(text: string, field: PhoneField): PhoneField {
  let typed = text.trimStart();
  if (!significant(typed)) return { value: "", country: field.country };

  // A code typed or pasted after the code already there replaces it.
  const plus = typed.lastIndexOf("+");
  if (plus > 0) {
    const before = significant(typed.slice(0, plus));
    const onlyCode = !before || (before[0] === "+" && !read(before).local);
    if (onlyCode) typed = typed.slice(plus);
  }
  // 00 is the plus, dialled.
  typed = typed.replace(/^00/, "+");
  if (significant(typed) === `${dialCode(field.country)}00`) typed = "+";

  if (!typed.startsWith("+")) {
    const whole = complete(typed, field.country);
    if (whole) return whole;
    const digits = significant(typed).replaceAll("+", "");
    // Only the plus was taken away: a code does not go without it.
    if (
      field.value.startsWith("+") &&
      `+${digits}` === significant(field.value)
    )
      return field;
    typed = dialCode(field.country) + digits;
  }
  return shown(parseIncompletePhoneNumber(typed), field.country);
}

/** The field once the shopper has left it. */
export function settlePhone(field: PhoneField): PhoneField {
  // A code with no number is an empty field.
  if (isCodeOnly(field.value)) return { value: "", country: field.country };
  return complete(field.value, field.country) ?? field;
}

/** The field with another country picked: its code, the same number. */
export function pickPhoneCountry(
  country: CountryCode,
  { value }: PhoneField,
): PhoneField {
  const { code, local } = read(value);
  // An unfinished or unknown code has nothing after it worth keeping.
  const number = value.startsWith("+") && !code ? "" : significant(local);
  if (!number) return { value: `${dialCode(country)} `, country };
  const { text } = read(dialCode(country) + number);
  return { value: text, country };
}

/** Whether the field holds nothing yet but a country code. */
export const isCodeOnly = (value: string) =>
  !significant(value) || (value.startsWith("+") && !read(value).local);

/**
 * One edit of the text box: what it shows and where its cursor goes. The
 * spaces come and go by themselves, so the cursor stays with the digit it
 * was before, counted from the end.
 */
export function typePhone(
  text: string,
  cursor: number,
  field: PhoneField,
  deleting?: "back" | "forward",
): PhoneField & { cursor: number } {
  let start = text.slice(0, cursor);
  let end = text.slice(cursor);
  // Only a space was deleted: the digit beside it goes instead.
  if (deleting && significant(text) === significant(field.value)) {
    if (deleting === "forward") end = end.replace(/^\D*\d/, "");
    else start = start.replace(/\d\D*$/, "");
  }
  const next = editPhone(start + end, field);
  let after = significant(end).length;
  let place = next.value.length;
  while (after > 0 && place > 0) {
    place -= 1;
    if (/[\d+]/.test(next.value[place])) after -= 1;
  }
  return { ...next, cursor: place };
}
