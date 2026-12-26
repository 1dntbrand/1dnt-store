"use client";
import { useStorefront } from "../storefront-context";
import { CheckIcon } from "./icons";

/** Bag → details → payment; the bag step goes back to the bag. */
export function CheckoutSteps() {
  const { t, openDialog } = useStorefront((state) => ({
    t: state.t,
    openDialog: state.openDialog,
  }));
  return (
    <ol className="checkout-steps" aria-label={t("checkoutSteps")}>
      <li data-state="done">
        <button type="button" onClick={() => openDialog("cartPanel")}>
          <span className="checkout-step-mark" aria-hidden="true">
            <CheckIcon />
          </span>
          {t("stepBag")}
        </button>
      </li>
      <li data-state="current" aria-current="step">
        <span className="checkout-step-mark" aria-hidden="true">
          2
        </span>
        {t("stepDetails")}
      </li>
      <li data-state="next">
        <span className="checkout-step-mark" aria-hidden="true">
          3
        </span>
        <span className="checkout-step-next">{t("stepPayment")}</span>
      </li>
    </ol>
  );
}
