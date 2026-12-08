import messages from "../data/messages.json";
import type { Language } from "./catalog";
import { isLanguage, pickLanguage, readLanguageCookie } from "./language";

// Texts for pages shown outside the storefront's own state: the error and
// not-found pages, which may render when the store itself failed.

const dictionary: Record<string, Partial<Record<Language, string>>> = messages;

/** A message in this language, English when it has no translation. */
export function statusText(language: Language, key: string): string {
  const entry = dictionary[key];
  return entry?.[language] ?? entry?.en ?? key;
}

/**
 * Browser side, for error pages: the language the page was rendered in
 * (the root layout sets <html lang>), else the saved choice, else the
 * browser's preference.
 */
export function browserLanguage(fromDocument: boolean): Language {
  if (fromDocument && isLanguage(document.documentElement.lang)) {
    return document.documentElement.lang;
  }
  return (
    readLanguageCookie() ??
    pickLanguage(undefined, navigator.languages.join(","))
  );
}
