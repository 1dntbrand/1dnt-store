"use client";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import type { Language } from "../lib/catalog";
import { browserLanguage, statusText } from "../lib/status-text";
import { StatusPage } from "./status-page";

const noChanges = () => () => {};

/**
 * What an error boundary shows: what happened, a way to try again, and a
 * way back. The language is read in the browser; the server render (and
 * the first paint of an error that happened there) uses English.
 */
export function ErrorView({
  retry,
  textKey,
  fromDocument = true,
}: {
  retry: () => void;
  /** The explanation under the title. */
  textKey: string;
  /** false when <html> is our own (global-error) and says nothing. */
  fromDocument?: boolean;
}) {
  const language = useSyncExternalStore<Language>(
    noChanges,
    () => browserLanguage(fromDocument),
    () => "en",
  );
  const text = (key: string) => statusText(language, key);
  return (
    <StatusPage
      icon="alert"
      title={text("errorPageTitle")}
      text={text(textKey)}
      help={text("resultHelp")}
    >
      <button
        type="button"
        className="btn result-action result-check"
        onClick={() => retry()}
      >
        {text("errorPageRetry")}
      </button>
      <Link className="btn result-action result-back" href="/" data-quiet="">
        {text("resultBackToShop")}
      </Link>
    </StatusPage>
  );
}
