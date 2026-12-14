// The company a shopper buys for when they want a VAT invoice (faktura VAT
// na firmę). Rules shared by the checkout form and the server, like
// contact.ts: what the form accepts, the server accepts too.
//
// Polish companies only: the store ships within Poland, and the invoice
// goes through KSeF, which finds the buyer by NIP. The address is two lines,
// as KSeF keeps it: street and number, then postcode and town.

/** Room for "PL 123-456-32-18" and stray spaces; the digits are checked. */
export const nipInputMaxLength = 20;
export const companyTextMinLength = 2;
export const companyNameMaxLength = 200;
export const companyStreetMaxLength = 150;
export const companyPostalCityMaxLength = 100;

/** What the order keeps: the NIP as ten digits, the rest trimmed. */
export type CompanyDetails = {
  nip: string;
  name: string;
  street: string;
  postalCity: string;
};

// The NIP check digit: the first nine digits times these weights, summed,
// modulo 11, is the tenth digit. A sum giving 10 is no NIP at all.
const nipWeights = [6, 5, 7, 2, 3, 4, 5, 6, 7];

/** A NIP without "PL", spaces and dashes; it may still be wrong. */
export function compactNip(value: string): string {
  const compact = value.replace(/[\s-]/g, "").toUpperCase();
  return compact.startsWith("PL") ? compact.slice(2) : compact;
}

/** Ten digits whose check digit matches. Ten equal digits match too, so
 * they are refused: "1111111111" is a placeholder, not a company. */
export function isNipChecksum(digits: string): boolean {
  if (!/^\d{10}$/.test(digits) || /^(\d)\1{9}$/.test(digits)) return false;
  const sum = nipWeights.reduce(
    (total, weight, index) => total + weight * Number(digits[index]),
    0,
  );
  const check = sum % 11;
  return check !== 10 && check === Number(digits[9]);
}

/** The NIP as ten digits, typed with or without "PL", spaces or dashes;
 * null when it is not a valid NIP. */
export function parseNip(value: string): string | null {
  if (value.length > nipInputMaxLength) return null;
  const digits = compactNip(value);
  return isNipChecksum(digits) ? digits : null;
}

/** A company name or street line, after trimming. */
export function isCompanyText(value: string, maxLength: number): boolean {
  const text = value.trim();
  return text.length >= companyTextMinLength && text.length <= maxLength;
}

/**
 * "05-500 Piaseczno" from "05-500 Piaseczno", "05500 Piaseczno" or
 * "05-500,  Piaseczno": a Polish postcode, then a town with at least one
 * letter, spaces tidied. null when the line does not start with a postcode.
 */
export function parsePostalCity(value: string): string | null {
  const line = value.trim().replace(/\s+/g, " ");
  const match = /^(\d{2})-?(\d{3})[ ,]+(.+)$/.exec(line);
  if (!match) return null;
  const town = match[3].trim();
  if (!/\p{L}/u.test(town)) return null;
  const postalCity = `${match[1]}-${match[2]} ${town}`;
  return postalCity.length <= companyPostalCityMaxLength ? postalCity : null;
}
