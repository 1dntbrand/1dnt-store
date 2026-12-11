import {
  getCountries,
  getCountryCallingCode,
  type CountryCode,
} from "libphonenumber-js/max";
import { sharedCodes } from "./phone-input";

export type PhoneCountry = {
  code: CountryCode;
  name: string;
  /** Without the plus. */
  dial: string;
  /** Its names in every language of the store, ready to be searched. */
  words: string[];
};

/** Where most shoppers' numbers are from: first in the list. */
export const commonCountries: CountryCode[] = ["PL", "UA", "BY", "DE"];

const searchLanguages = ["pl", "en", "ru", "uk"];

/** Lower case and without accents: "Łotwa" is found by "lotwa". */
const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replaceAll("ł", "l")
    .trim();

/** Every country: the common ones, then the rest by name. */
export function phoneCountries(language: string): PhoneCountry[] {
  const nameIn = (locale: string) => {
    const names = new Intl.DisplayNames(locale, { type: "region" });
    return (code: CountryCode) => names.of(code) ?? code;
  };
  const shownName = nameIn(language);
  const everyName = searchLanguages.map(nameIn);
  const { compare } = new Intl.Collator(language);
  const place = (code: CountryCode) => {
    const index = commonCountries.indexOf(code);
    return index === -1 ? commonCountries.length : index;
  };
  return getCountries()
    .map((code) => ({
      code,
      name: shownName(code),
      dial: getCountryCallingCode(code),
      words: everyName.map((name) => plain(name(code))),
    }))
    .sort((a, b) => place(a.code) - place(b.code) || compare(a.name, b.name));
}

/** The countries a search finds, by name or by code, the closest first. */
export function findCountries(
  countries: PhoneCountry[],
  search: string,
): PhoneCountry[] {
  const query = plain(search);
  if (!query) return countries;

  const digits = query.replace(/^(?:\+|00)/, "").replace(/[\s()-]/g, "");
  if (/^\d*$/.test(digits)) {
    const rank = ({ code, dial }: PhoneCountry) =>
      dial !== digits ? 2 : sharedCodes[dial] === code ? 0 : 1;
    return countries
      .filter(({ dial }) => dial.startsWith(digits))
      .sort((a, b) => rank(a) - rank(b));
  }
  const rank = ({ name, words }: PhoneCountry) => {
    if (plain(name).startsWith(query)) return 0;
    if (words.some((word) => word.startsWith(query))) return 1;
    if (
      words.some((word) =>
        word.split(/[\s(-]+/).some((part) => part.startsWith(query)),
      )
    )
      return 2;
    return words.some((word) => word.includes(query)) ? 3 : 4;
  };
  return countries
    .map((country) => ({ country, rank: rank(country) }))
    .filter((found) => found.rank < 4)
    .sort((a, b) => a.rank - b.rank)
    .map((found) => found.country);
}
