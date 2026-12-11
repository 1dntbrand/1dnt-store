// How the owner reads an order, in the orders sheet and in Telegram alike:
// in Russian, with money the Polish way.

/** Grosze as the owner reads them: "282,99 zł". */
export function zloty(grosze: number): string {
  return new Intl.NumberFormat("pl-PL", {
    style: "currency",
    currency: "PLN",
  })
    .format(grosze / 100)
    .replace(/ /g, " ");
}

const languageNames: Partial<Record<string, string>> = {
  en: "Английский",
  pl: "Польский",
  ru: "Русский",
  uk: "Украинский",
};

/** The shopper's site language, named in Russian: "pl" is "Польский". */
export function languageName(code: string): string {
  return languageNames[code] ?? code;
}
