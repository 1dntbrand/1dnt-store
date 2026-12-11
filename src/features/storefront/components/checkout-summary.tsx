"use client";
import { useId, useState } from "react";
import { useStorefront } from "../storefront-context";
import { OrderItems, OrderTotals } from "./cart";
import { PaymentMarks } from "./payment-marks";

/** The order beside the form; on phones it folds into a toggle. */
export function CheckoutSummary({ compact }: { compact: boolean }) {
  const { t, openDialog, cartCount, money, total } = useStorefront((state) => ({
    t: state.t,
    openDialog: state.openDialog,
    cartCount: state.cartCount,
    money: state.money,
    total: state.pricing.grandTotal,
  }));
  const [reviewOpen, setReviewOpen] = useState(false);
  const id = useId();
  return (
    <aside className="checkout-summary" aria-label={t("orderSummary")}>
      {compact ? (
        <button
          type="button"
          className="mobile-order-toggle"
          aria-expanded={reviewOpen}
          aria-controls={`${id}-review`}
          onClick={() => setReviewOpen((value) => !value)}
        >
          <span>
            {t("orderSummary")} ({cartCount})
          </span>
          <strong>{money(total)}</strong>
          <span className="disclosure-chevron" aria-hidden="true" />
        </button>
      ) : (
        <h3>{t("orderSummary")}</h3>
      )}
      <div
        id={`${id}-review`}
        hidden={compact && !reviewOpen}
        className="checkout-order-content"
      >
        <OrderItems />
        <OrderTotals />
        <button
          type="button"
          className="text-button"
          onClick={() => openDialog("cartPanel")}
        >
          {t("editOrder")}
        </button>
      </div>
      {/* Wide screens: the ways to pay under the total, where the summary
          has room; the form beside it stays within the window. */}
      {!compact && <PaymentMarks />}
    </aside>
  );
}
