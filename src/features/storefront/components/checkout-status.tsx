"use client";
import { useStorefront } from "../storefront-context";
import type { CheckoutStatus } from "../lib/use-checkout-request";

/** What happened to the last request, under the pay button. */
export function CheckoutStatusArea({
  status,
  onRetry,
  onConfirmTotal,
}: {
  /** The status as shown (useCheckoutRequest's shownStatus). */
  status: CheckoutStatus;
  /** Sends the form again through its checks. */
  onRetry: () => void;
  /** Goes on to the payment at the changed total. */
  onConfirmTotal: (url: string) => void;
}) {
  const { t, money, openService } = useStorefront((state) => ({
    t: state.t,
    money: state.money,
    openService: state.openService,
  }));
  return (
    // Always present, so screen readers announce what appears.
    <div className="checkout-status" role="status">
      {status.kind === "message" && (
        <div className="state-in">
          <p
            className={
              status.message === "checkoutCancelled"
                ? "field-hint"
                : "field-error"
            }
          >
            {t(status.message)}
          </p>
          {status.retry && (
            <button type="button" className="text-button" onClick={onRetry}>
              {t("checkoutRetry")}
            </button>
          )}
          {/* Availability changes with a new release; the page open now does
              not know it yet. The form is kept. */}
          {status.message === "checkoutFixCart" && (
            <button
              type="button"
              className="text-button"
              onClick={() => window.location.reload()}
            >
              {t("checkoutReload")}
            </button>
          )}
          {status.message === "checkoutError" && (
            <button
              type="button"
              className="text-button"
              onClick={() => openService("contact", "checkoutPanel")}
            >
              {t("checkoutContact")}
            </button>
          )}
        </div>
      )}
      {status.kind === "confirmTotal" && (
        <div className="state-in">
          <p>{t("checkoutTotalChanged", { total: money(status.total) })}</p>
          <button
            type="button"
            className="btn"
            onClick={() => onConfirmTotal(status.url)}
          >
            {t("checkoutTotalConfirm", { total: money(status.total) })}
          </button>
        </div>
      )}
    </div>
  );
}
