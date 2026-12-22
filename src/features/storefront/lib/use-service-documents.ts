import { useEffect, useState } from "react";
import type { Language } from "./catalog";
import type { ServiceDocuments } from "./service-text";

// The documents are long, so each language is a file of its own that the
// browser asks for only when a shopper opens one of them.
const load: Record<Language, () => Promise<unknown>> = {
  en: () => import("../data/documents/en.json"),
  pl: () => import("../data/documents/pl.json"),
  ru: () => import("../data/documents/ru.json"),
  uk: () => import("../data/documents/uk.json"),
};

export function useServiceDocuments(language: Language) {
  const [result, setResult] = useState<{
    language: Language;
    documents: ServiceDocuments | null;
  }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    const show = (documents: ServiceDocuments | null) => {
      if (current) setResult({ language, documents });
    };
    load[language]().then(
      (file) => show((file as { default: ServiceDocuments }).default),
      () => show(null),
    );
    return () => {
      current = false;
    };
  }, [language, attempt]);

  const ready = result?.language === language;
  return {
    documents: ready ? result.documents : null,
    failed: ready && !result.documents,
    retry: () => {
      setResult(undefined);
      setAttempt((count) => count + 1);
    },
  };
}
