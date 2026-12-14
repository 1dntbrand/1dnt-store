// The company a shopper buys for when they want a VAT invoice (faktura VAT
// na firmę). Rules shared by the checkout form and the server, like
// contact.ts: what the form accepts, the server accepts too.
//
// Only the NIP is asked: the invoice goes through the seller's invoicing
// system, which takes the company's name and address from the REGON
// register (GUS) by the NIP. Polish companies only: the store ships within
// Poland, and KSeF finds the buyer by NIP.

/** Room for "PL 123-456-32-18" and stray spaces; the digits are checked. */
export const nipInputMaxLength = 20;

/** What the order keeps: the NIP as ten digits. */
export type CompanyDetails = { nip: string };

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
