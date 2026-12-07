"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { OrderResult } from "@/domain/commerce/order-result";
import { useStorefront } from "../storefront-context";
import { readSnapshot } from "../lib/storage";
import { clearAttempt } from "../lib/checkout-attempt";
import { clearFormDraft } from "../lib/checkout-form-draft";
import {
  isCartCleared,
  markCartCleared,
  paidCartCleanup,
} from "../lib/paid-cart";
import { SwapLabel } from "./swap-label";
import "./checkout-result.css";

/** The signed link's query, sent back as is when checking again. */
export type ResultLink = { order: string; expires: string; token: string };

// While the payment is being confirmed the page asks again, less and less
// often: most payments settle within seconds, a bank transfer may take
// minutes. After the last try the shopper can ask once more by hand.
const RECHECK_SECONDS = [2, 3, 5, 8, 13, 21, 30, 30, 30, 60, 60, 60];

/** The result page: where the payment stands and what happens next. */
export function CheckoutResultView({
  initial,
  link,
}: {
  initial: OrderResult;
  link: ResultLink;
}) {
  const { t, money, changeQuantities } = useStorefront((state) => ({
    t: state.t,
    money: state.money,
    changeQuantities: state.changeQuantities,
  }));
  const [result, setResult] = useState(initial);
  const [tries, setTries] = useState(0);
  const [checking, setChecking] = useState(false);
  // Paid units of a line whose quantity changed in another tab: kept, and
  // the shopper is asked to check the bag.
  const [checkBag, setCheckBag] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  async function checkAgain() {
    if (checking) return;
    setChecking(true);
    try {
      const query = new URLSearchParams(link).toString();
      const response = await fetch(`/api/checkout/result?${query}`, {
        cache: "no-store",
      });
      const body: unknown = await response.json().catch(() => null);
      if (isResult(body)) setResult(body);
    } catch {
      // Offline for a moment: the next try asks again.
    } finally {
      setChecking(false);
      setTries((count) => count + 1);
    }
  }

  // Ask again while pending, with growing pauses.
  useEffect(() => {
    if (result.status !== "pending" || tries >= RECHECK_SECONDS.length) return;
    const timer = window.setTimeout(
      () => void checkAgain(),
      RECHECK_SECONDS[tries] * 1000,
    );
    return () => window.clearTimeout(timer);
    // checkAgain only reads the link, which never changes on this page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result.status, tries]);

  // Paid: the order's lines leave the bag once, and this tab forgets the
  // attempt and the typed contacts, so the next order starts fresh.
  useEffect(() => {
    if (result.status !== "paid") return;
    clearAttempt(sessionStorage);
    clearFormDraft(sessionStorage);
    if (isCartCleared(localStorage, result.orderId)) return;
    // The bag as saved; the store was filled from it just before this runs.
    const cleanup = paidCartCleanup(readSnapshot().cart, result.lines);
    changeQuantities(cleanup.remove.map((id) => ({ id, qty: 0 })));
    markCartCleared(localStorage, result.orderId);
    if (cleanup.check.length > 0) {
      // Not during this effect's own pass: React would render twice.
      queueMicrotask(() => setCheckBag(true));
    }
  }, [result, changeQuantities]);

  // A changed state is announced and focused, so a screen reader hears it.
  const shownStatus = result.status;
  useEffect(() => {
    heading.current?.focus();
  }, [shownStatus]);

  return (
    <main className="result-page">
      <header className="result-top">
        <Link href="/" className="result-brand">
          ONE IDENTITY
        </Link>
      </header>
      <section className="result-card" aria-live="polite">
        {result.status === "not_found" ? (
          <>
            <h1 ref={heading} tabIndex={-1}>
              {t("resultNotFoundTitle")}
            </h1>
            <p>{t("resultNotFoundText")}</p>
          </>
        ) : (
          <>
            <p className="result-order">
              {t("resultOrderNumber", { order: result.orderId })} ·{" "}
              {money(result.total)}
            </p>
            {result.status === "pending" && (
              <>
                {/* The spinner says the page is still asking by itself; it
                    goes once the automatic checks are over and the button
                    takes their place. */}
                <h1 ref={heading} tabIndex={-1} className="result-pending">
                  {tries < RECHECK_SECONDS.length && (
                    <span className="spinner" aria-hidden="true" />
                  )}
                  {t("resultPendingTitle")}
                </h1>
                <p>{t("resultPendingText")}</p>
                {tries >= RECHECK_SECONDS.length && (
                  <button
                    type="button"
                    className="btn result-check"
                    aria-disabled={checking || undefined}
                    aria-busy={checking || undefined}
                    onClick={() => void checkAgain()}
                  >
                    <SwapLabel
                      shown={checking ? 1 : 0}
                      options={[
                        t("resultCheckAgain"),
                        <>
                          <span className="spinner" aria-hidden="true" />
                          {t("resultChecking")}
                        </>,
                      ]}
                    />
                  </button>
                )}
              </>
            )}
            {result.status === "paid" && (
              <>
                <h1 ref={heading} tabIndex={-1}>
                  {t("resultPaidTitle")}
                </h1>
                <ul className="result-next">
                  <li>{t("resultNextReceipt")}</li>
                  <li>{t("resultNextConfirmation")}</li>
                  <li>{t("resultNextMaking")}</li>
                </ul>
                {checkBag && (
                  <p className="field-hint" role="status">
                    {t("resultCheckBag")}
                  </p>
                )}
              </>
            )}
            {result.status === "failed" && (
              <>
                <h1 ref={heading} tabIndex={-1}>
                  {t("resultFailedTitle")}
                </h1>
                <p>{t("resultFailedText")}</p>
              </>
            )}
          </>
        )}
        <p className="result-help">{t("resultHelp")}</p>
        <Link className="btn result-back" href="/">
          {t("resultBackToShop")}
        </Link>
      </section>
    </main>
  );
}

function isResult(value: unknown): value is OrderResult {
  if (typeof value !== "object" || value === null || !("status" in value))
    return false;
  const status = value.status;
  if (status === "not_found") return true;
  return (
    (status === "pending" || status === "paid" || status === "failed") &&
    "orderId" in value &&
    typeof value.orderId === "string" &&
    "total" in value &&
    typeof value.total === "number" &&
    "lines" in value &&
    Array.isArray(value.lines)
  );
}
