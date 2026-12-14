import messages from "@/features/storefront/data/messages.json";
import type { Language } from "@/features/storefront/lib/catalog";

// The store's texts (src/features/storefront/data/messages.json) as the
// server reads them: the payment page in the shopper's language, the
// owner's book in Russian.

const dictionary: Partial<Record<string, Partial<Record<Language, string>>>> =
  messages;

/** The text of `key` in this language, else in English, else the key. */
export function message(key: string, language: string): string {
  const entry = dictionary[key];
  return entry?.[language as Language] ?? entry?.en ?? key;
}
