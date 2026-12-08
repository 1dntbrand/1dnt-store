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
import { CheckIcon } from "./icons";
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

  const autoChecking =
    result.status === "pending" && tries < RECHECK_SECONDS.length;

  return (
    <div className="result-page">
      <header className="result-top">
        <Link href="/" className="result-brand" aria-label="ONE IDENTITY">
          <span className="mark" aria-hidden="true">
            <span>1D</span>
            <span>NT</span>
          </span>
          <span className="result-brand-name" aria-hidden="true">
            ONE IDENTITY
          </span>
        </Link>
      </header>
      <main className="result-card" aria-live="polite">
        <StatusMark status={result.status} spinning={autoChecking} />
        {result.status !== "not_found" && (
          <p className="result-order">
            {t("resultOrderNumber", { order: result.orderId })} ·{" "}
            {money(result.total)}
          </p>
        )}
        {result.status === "not_found" && (
          <>
            <h1 ref={heading} tabIndex={-1}>
              {t("resultNotFoundTitle")}
            </h1>
            <p className="result-text">{t("resultNotFoundText")}</p>
          </>
        )}
        {result.status === "pending" && (
          <>
            <h1 ref={heading} tabIndex={-1}>
              {t("resultPendingTitle")}
            </h1>
            {/* Once the automatic checks are over the page no longer
                updates by itself: the text sends the shopper to the button. */}
            <p className="result-text">
              {t(
                autoChecking ? "resultPendingText" : "resultPendingTextManual",
              )}
            </p>
            {!autoChecking && (
              <button
                type="button"
                className="btn result-action result-check"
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
            {/* Two lines in the hero's voice: plain thanks, then the news in
                the olive serif accent. */}
            <h1 ref={heading} tabIndex={-1} className="result-paid-title">
              <span>{t("resultPaidThanks")}</span>{" "}
              <em>{t("resultPaidAccent")}</em>
            </h1>
            <ol className="result-steps">
              <li data-now="">
                <span className="result-when">{t("resultWhenNow")}</span>
                <span>{t("resultNextReceipt")}</span>
              </li>
              <li>
                <span className="result-when">{t("resultWhenDay")}</span>
                <span>{t("resultNextConfirmation")}</span>
              </li>
              <li>
                <span className="result-when">{t("resultWhenMaking")}</span>
                <span>{t("resultNextMaking")}</span>
              </li>
            </ol>
            {checkBag && (
              <p className="field-hint result-text" role="status">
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
            <p className="result-text">{t("resultFailedText")}</p>
          </>
        )}
        {/* Beside the "check again" button the way back steps aside. */}
        <Link
          className="btn result-action result-back"
          href="/"
          data-quiet={
            result.status === "pending" && !autoChecking ? "" : undefined
          }
        >
          {t("resultBackToShop")}
        </Link>
        <p className="result-help">{t("resultHelp")}</p>
      </main>
    </div>
  );
}

/** The round mark above the title: the state at a glance. */
function StatusMark({
  status,
  spinning,
}: {
  status: OrderResult["status"];
  spinning: boolean;
}) {
  return (
    <span className="result-mark" data-status={status} aria-hidden="true">
      {status === "paid" && <CheckIcon className="result-mark-icon" />}
      {status === "pending" &&
        (spinning ? (
          <span className="spinner" />
        ) : (
          <svg {...markIcon} className="result-mark-icon">
            <circle cx="12" cy="12" r="7.5" />
            <path d="M12 8v4.2l2.8 1.8" />
          </svg>
        ))}
      {status === "failed" && (
        <svg {...markIcon} className="result-mark-icon">
          <path d="M7.5 7.5l9 9M16.5 7.5l-9 9" />
        </svg>
      )}
      {status === "not_found" && (
        <svg {...markIcon} className="result-mark-icon">
          <path d="M9.5 9.2a2.6 2.6 0 0 1 5 1c0 1.8-2.5 2.2-2.5 3.8" />
          <path d="M12 17.2v.1" />
        </svg>
      )}
    </span>
  );
}

const markIcon = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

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
