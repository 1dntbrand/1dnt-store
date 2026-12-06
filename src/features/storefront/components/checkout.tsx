"use client";
import { parseContactPhone } from "@/domain/commerce/phone";
import type { CountryCode } from "libphonenumber-js/max";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { useStorefront } from "../storefront-context";
import { Dialog } from "./dialog";
import { CloseButton } from "./close-button";
import { type PickupPoint } from "../lib/inpost-geowidget";
import { InpostPickup } from "./inpost-pickup";
import { readFormDraft, saveFormDraft } from "../lib/checkout-form-draft";
import type { CheckoutDraft } from "../lib/checkout-attempt";
import { isLanguage } from "../lib/language";
import {
  contactFields,
  emptyContactValues,
  isContactFieldInvalid,
  type ContactField,
  type ContactValues,
} from "../lib/checkout-contact";
import {
  useCheckoutRequest,
  type CheckoutFocusTarget,
} from "../lib/use-checkout-request";
import { useCompactLayout } from "../lib/use-compact-layout";
import { CheckoutContactFields } from "./checkout-contact-fields";
import { CheckoutStatusArea } from "./checkout-status";
import { CheckoutSummary } from "./checkout-summary";
import { CheckoutSteps } from "./checkout-steps";

export function Checkout({
  returnedFromPayment = false,
}: {
  /** The shopper came back from Stripe with "cancel": say the bag is kept. */
  returnedFromPayment?: boolean;
}) {
  const {
    t,
    closeDialog,
    openService,
    cartCount,
    money,
    total,
    cart,
    language,
  } = useStorefront((state) => ({
    t: state.t,
    closeDialog: state.closeDialog,
    openService: state.openService,
    cartCount: state.cartCount,
    money: state.money,
    total: state.pricing.grandTotal,
    cart: state.cart,
    language: state.language,
  }));
  const compact = useCompactLayout();
  // What the shopper typed before Stripe's cancel link reloaded the page
  // (lib/checkout-form-draft.ts). Read once, when the checkout first opens.
  const [restored] = useState(() =>
    typeof window === "undefined" ? null : readFormDraft(sessionStorage),
  );
  const [values, setValues] = useState<ContactValues>(
    () => restored?.values ?? emptyContactValues,
  );
  const [phoneCountry, setPhoneCountry] = useState<CountryCode>(
    () => (restored?.phoneCountry as CountryCode | undefined) ?? "PL",
  );
  const [pickupPoint, setPickupPoint] = useState<PickupPoint | null>(
    () => restored?.pickupPoint ?? null,
  );
  // Polish consumer law: the store terms are accepted before the order.
  const [accepted, setAccepted] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  // Show a field's error once the shopper has left it, not while typing.
  // Passing through an empty field (or closing the checkout from it) is
  // not a mistake yet: "required" waits for the submit.
  const [touched, setTouched] = useState<ReadonlySet<ContactField>>(
    () => new Set(),
  );
  // Left: closed, or replaced by a dialog that does not lead back here. The
  // terms, privacy and returns pages open over the checkout and return to
  // it, so the form stays as it was.
  const left = useStorefront(
    (state) =>
      state.activeDialog !== "checkoutPanel" &&
      !(
        state.activeDialog === "serviceDialog" &&
        state.serviceReturn === "checkoutPanel"
      ),
  );
  // Coming back starts without the old errors: what was typed stays, and a
  // field is checked again once the shopper leaves it or submits. Cleared on
  // the way in, not out, so the closing sheet does not change as it fades.
  const [wasLeft, setWasLeft] = useState(left);
  if (left !== wasLeft) {
    setWasLeft(left);
    if (!left) {
      setSubmitted(false);
      setTouched(new Set());
    }
  }
  // Every change is kept for this tab, so a return from Stripe keeps it.
  useEffect(() => {
    saveFormDraft(sessionStorage, { values, phoneCountry, pickupPoint });
  }, [values, phoneCountry, pickupPoint]);

  const form = useRef<HTMLFormElement>(null);
  const pickup = useRef<HTMLButtonElement>(null);
  const consent = useRef<HTMLInputElement>(null);
  const id = useId();
  const phone = parseContactPhone(values.phone, phoneCountry);

  const invalid = (name: ContactField) =>
    isContactFieldInvalid(name, values, phone, phoneCountry);
  const errorShown = (name: ContactField) =>
    (submitted || touched.has(name)) && invalid(name);
  const leave = (name: ContactField) => {
    if (values[name].trim())
      setTouched((current) => new Set(current).add(name));
  };
  function focus(target: CheckoutFocusTarget) {
    if (target === "pickup") pickup.current?.focus();
    else if (target === "terms") consent.current?.focus();
    else
      form.current
        ?.querySelector<HTMLInputElement>(`[name="${target}"]`)
        ?.focus();
  }

  // What the form would send now. Before submit the phone may still be
  // incomplete: the raw text keeps two different numbers apart in the key.
  const draftNow = (): CheckoutDraft => ({
    items: cart,
    contact: { ...values, phone: phone?.number ?? values.phone },
    pickupPointId: pickupPoint?.id ?? "",
    language: isLanguage(language) ? language : "en",
  });
  const { shownStatus, sendCheckout } = useCheckoutRequest({
    draftNow,
    canSend: Boolean(phone && pickupPoint),
    shownTotal: total,
    returnedFromPayment,
    focus,
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    const firstInvalid = contactFields.find((field) => invalid(field.name));
    if (firstInvalid) return focus(firstInvalid.name);
    if (!pickupPoint) return focus("pickup");
    if (!accepted) return focus("terms");
    // Not awaited: submit only starts the request, sendCheckout shows the
    // outcome itself.
    void sendCheckout();
  }
  // Enter in a contact field goes on to the next one, as the "Next" key on a
  // phone keyboard promises, instead of submitting a half-filled form and
  // marking every field still ahead as missing. From the phone it goes on to
  // the pickup point while none is chosen; after that Enter submits.
  function moveOnEnter(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    const name = (event.target as HTMLElement).getAttribute("name");
    const index = contactFields.findIndex((field) => field.name === name);
    if (index === -1) return;
    const next = contactFields[index + 1];
    if (next) {
      event.preventDefault();
      focus(next.name);
    } else if (!pickupPoint) {
      event.preventDefault();
      focus("pickup");
    }
  }

  const sending = shownStatus.kind === "sending";
  return (
    <Dialog
      id="checkoutPanel"
      className="checkout-panel"
      labelledBy="checkoutTitle"
    >
      {/* Wide screens: the steps share the title row, so the whole form fits
          without scrolling. Phones: they get their own row, which scrolls
          away and leaves only the title pinned. */}
      <div className="panel-top">
        <h2 id="checkoutTitle">{t("checkoutTitle")}</h2>
        {!compact && <CheckoutSteps />}
        <CloseButton label={t("guideClose")} onClick={closeDialog} />
      </div>
      {compact && <CheckoutSteps />}
      {cartCount === 0 ? (
        <div className="cart-empty">
          <p>{t("cartEmpty")}</p>
          <button className="btn" type="button" onClick={closeDialog}>
            {t("continueShopping")}
          </button>
        </div>
      ) : (
        <div className="checkout-layout">
          <CheckoutSummary compact={compact} />
          <form
            ref={form}
            className="checkout-form"
            noValidate
            onSubmit={submit}
            onKeyDown={moveOnEnter}
          >
            <CheckoutContactFields
              id={id}
              values={values}
              onValueChange={(name, value) =>
                setValues((current) => ({ ...current, [name]: value }))
              }
              phoneCountry={phoneCountry}
              onPhoneCountryChange={setPhoneCountry}
              errorShown={errorShown}
              onLeave={leave}
              pointChosen={pickupPoint !== null}
            />
            <section
              className="delivery-section"
              aria-labelledby="deliveryTitle"
            >
              <h3 id="deliveryTitle">{t("deliveryTitle")}</h3>
              <p>{t("pickupDescription")}</p>
              <InpostPickup
                value={pickupPoint}
                onChange={setPickupPoint}
                buttonRef={pickup}
                missing={submitted && !pickupPoint}
              />
            </section>
            <div className="checkout-submit">
              <div className="checkout-consent">
                <label className="checkout-consent-check">
                  <input
                    ref={consent}
                    type="checkbox"
                    name="terms"
                    checked={accepted}
                    onChange={(event) => setAccepted(event.target.checked)}
                    aria-invalid={submitted && !accepted}
                    aria-describedby={`${id}-terms-error`}
                  />
                  <span>{t("termsConsent")}</span>
                </label>
                {/* Both open over the checkout and close back to it. */}
                <p className="checkout-consent-links">
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => openService("terms", "checkoutPanel")}
                  >
                    {t("termsLink")}
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => openService("privacy", "checkoutPanel")}
                  >
                    {t("privacyLink")}
                  </button>
                </p>
                <span
                  id={`${id}-terms-error`}
                  className="field-error"
                  aria-live="polite"
                >
                  {submitted && !accepted && (
                    <span className="state-in">{t("termsRequired")}</span>
                  )}
                </span>
              </div>
              {/* aria-disabled, not disabled: a disabled button would drop
                  keyboard focus in the middle of the request. */}
              <button
                className="btn"
                type="submit"
                aria-disabled={sending}
                aria-busy={sending}
              >
                <span>
                  {t(sending ? "checkoutSending" : "continuePayment")}
                </span>
                <span className="checkout-payment-total">{money(total)}</span>
              </button>
              {/* Retry goes through the form, so its checks run again. */}
              <CheckoutStatusArea
                status={shownStatus}
                onRetry={() => form.current?.requestSubmit()}
              />
              <p className="checkout-trust">
                <span>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    aria-hidden="true"
                  >
                    <rect x="5" y="10.5" width="14" height="10" rx="2" />
                    <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
                  </svg>
                  {t("securePayment")}
                </span>
                {/* The returns page opens over the checkout and closes back
                    to it, with everything entered still in place. */}
                <button
                  type="button"
                  className="text-button"
                  onClick={() => openService("returns", "checkoutPanel")}
                >
                  {t("productReturnPolicy")}
                </button>
              </p>
            </div>
          </form>
        </div>
      )}
    </Dialog>
  );
}
