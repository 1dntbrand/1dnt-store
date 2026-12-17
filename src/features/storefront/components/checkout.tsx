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
  companyDetails,
  companyFields,
  companyPurchases,
  emptyCompanyValues,
  isCompanyFieldInvalid,
  type BuyerType,
  type CompanyField,
  type CompanyValues,
} from "../lib/checkout-company";
import {
  useCheckoutRequest,
  type CheckoutFocusTarget,
} from "../lib/use-checkout-request";
import { useCompactLayout, useFoldedSummary } from "../lib/use-compact-layout";
import { CheckoutContactFields } from "./checkout-contact-fields";
import { CheckoutCompanyFields } from "./checkout-company-fields";
import { CheckoutStatusArea } from "./checkout-status";
import { CheckoutSummary } from "./checkout-summary";
import { lineIcon } from "./icons";
import { CheckoutSteps } from "./checkout-steps";
import { SwapLabel } from "./swap-label";
import { PaymentMarks } from "./payment-marks";
import { scrollBehavior } from "../lib/motion";

/** A text field of the form: a contact, or the company's for an invoice. */
type FormField = ContactField | CompanyField;

const isCompanyField = (name: FormField): name is CompanyField =>
  companyFields.some((field) => field.name === name);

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
  const foldSummary = useFoldedSummary();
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
  const [buyerType, setBuyerType] = useState<BuyerType>(
    () => restored?.buyerType ?? "person",
  );
  // Kept when the shopper switches back to buying for themselves; sent
  // only while "company" is chosen.
  const [company, setCompany] = useState<CompanyValues>(
    () => restored?.company ?? emptyCompanyValues,
  );
  // A draft saved while companies were offered may still say "company".
  const asCompany = companyPurchases && buyerType === "company";
  // Polish consumer law: the store terms are accepted before the order.
  const [accepted, setAccepted] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  // Show a field's error once the shopper has left it, not while typing.
  // Passing through an empty field (or closing the checkout from it) is
  // not a mistake yet: "required" waits for the submit.
  const [touched, setTouched] = useState<ReadonlySet<FormField>>(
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
    saveFormDraft(sessionStorage, {
      values,
      phoneCountry,
      pickupPoint,
      buyerType,
      company,
    });
  }, [values, phoneCountry, pickupPoint, buyerType, company]);

  const form = useRef<HTMLFormElement>(null);
  const pickup = useRef<HTMLButtonElement>(null);
  const consent = useRef<HTMLInputElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const id = useId();
  const phone = parseContactPhone(values.phone, phoneCountry);

  const invalid = (name: FormField) =>
    isCompanyField(name)
      ? isCompanyFieldInvalid(name, company)
      : isContactFieldInvalid(name, values, phone);
  const errorShown = (name: FormField) =>
    (submitted || touched.has(name)) && invalid(name);
  const leave = (name: FormField) => {
    const value = isCompanyField(name) ? company[name] : values[name];
    if (value.trim()) setTouched((current) => new Set(current).add(name));
  };
  // The text fields in the order the shopper meets them.
  const formFields: FormField[] = [
    ...contactFields.map((field) => field.name),
    ...(asCompany ? companyFields.map((field) => field.name) : []),
  ];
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
    contact: {
      ...values,
      phone: phone?.number ?? values.phone,
      ...(asCompany ? { company: companyDetails(company) } : {}),
    },
    pickupPointId: pickupPoint?.id ?? "",
    language: isLanguage(language) ? language : "en",
  });
  const { shownStatus, sendCheckout, confirmTotal } = useCheckoutRequest({
    draftNow,
    canSend: Boolean(phone && pickupPoint),
    shownTotal: total,
    returnedFromPayment,
    focus,
  });

  // From the moment the order is sent until the browser leaves for the
  // payment (or an answer comes back), the form rests: what was sent is
  // what gets paid.
  const sending = shownStatus.kind === "sending";
  const busy = sending || shownStatus.kind === "leaving";

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setSubmitted(true);
    const firstInvalid = formFields.find((name) => invalid(name));
    if (firstInvalid) return focus(firstInvalid);
    if (!pickupPoint) return focus("pickup");
    if (!accepted) return focus("terms");
    // The button carries the progress: focus goes to it, so a phone closes
    // its keyboard and the shopper sees the button working.
    const button = submitButton.current;
    if (button && document.activeElement !== button) {
      button.focus({ preventScroll: true });
      button.scrollIntoView({ block: "nearest", behavior: scrollBehavior() });
    }
    // Not awaited: submit only starts the request, sendCheckout shows the
    // outcome itself.
    void sendCheckout();
  }
  // Enter in a text field goes on to the next one, as the "Next" key on a
  // phone keyboard promises, instead of submitting a half-filled form and
  // marking every field still ahead as missing. From the last one (the
  // phone, or the company's NIP) it goes on to the pickup point while none
  // is chosen; after that Enter submits.
  function moveOnEnter(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    const name = (event.target as HTMLElement).getAttribute("name");
    const index = formFields.findIndex((field) => field === name);
    if (index === -1) return;
    const next = formFields[index + 1];
    if (next) {
      event.preventDefault();
      focus(next);
    } else if (!pickupPoint) {
      event.preventDefault();
      focus("pickup");
    }
  }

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
          <CheckoutSummary compact={foldSummary} />
          <form
            ref={form}
            className="checkout-form"
            data-busy={busy || undefined}
            noValidate
            onSubmit={submit}
            onKeyDown={moveOnEnter}
          >
            <CheckoutContactFields
              id={id}
              values={values}
              onValueChange={(name, value) => {
                if (!busy)
                  setValues((current) => ({ ...current, [name]: value }));
              }}
              phoneCountry={phoneCountry}
              onPhoneChange={({ value, country }) => {
                if (busy) return;
                setValues((current) => ({ ...current, phone: value }));
                setPhoneCountry(country);
              }}
              errorShown={errorShown}
              onLeave={leave}
              pointChosen={pickupPoint !== null}
              buyerType={asCompany ? "company" : "person"}
              onBuyerTypeChange={(type) => {
                if (!busy) setBuyerType(type);
              }}
            >
              {asCompany && (
                <CheckoutCompanyFields
                  id={id}
                  values={company}
                  onValueChange={(name, value) => {
                    if (!busy)
                      setCompany((current) => ({ ...current, [name]: value }));
                  }}
                  errorShown={errorShown}
                  onLeave={leave}
                  pointChosen={pickupPoint !== null}
                />
              )}
            </CheckoutContactFields>
            <section
              className="delivery-section"
              aria-labelledby="deliveryTitle"
            >
              <h3 id="deliveryTitle">{t("deliveryTitle")}</h3>
              <p>{t("pickupDescription")}</p>
              <InpostPickup
                value={pickupPoint}
                onChange={(point) => {
                  if (!busy) setPickupPoint(point);
                }}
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
                    onChange={(event) => {
                      if (!busy) setAccepted(event.target.checked);
                    }}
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
                ref={submitButton}
                className="btn"
                type="submit"
                aria-disabled={busy || undefined}
                aria-busy={busy || undefined}
              >
                {/* Two steps the shopper can tell apart: the order is being
                    checked, then the payment page is opening. A step takes
                    the whole button (the total is in the summary), so even
                    a long one fits a narrow phone on one line and the
                    button never changes its size. */}
                <SwapLabel
                  shown={busy ? (sending ? 1 : 2) : 0}
                  options={[
                    <>
                      <span>{t("continuePayment")}</span>
                      <span className="checkout-payment-total">
                        {money(total)}
                      </span>
                    </>,
                    <>
                      <span className="spinner" aria-hidden="true" />
                      {t("checkoutSending")}
                    </>,
                    <>
                      <span className="spinner" aria-hidden="true" />
                      {t("checkoutLeaving")}
                    </>,
                  ]}
                />
              </button>
              {/* Retry goes through the form, so its checks run again. */}
              <CheckoutStatusArea
                status={shownStatus}
                onRetry={() => form.current?.requestSubmit()}
                onConfirmTotal={confirmTotal}
              />
              {/* The ways to pay and the safety line: side by side where
                  the form has room for both, stacked and centred where it
                  is narrow. */}
              <div className="checkout-assurance">
                <PaymentMarks />
                <p className="checkout-trust">
                  <span>
                    <svg {...lineIcon} strokeWidth={2}>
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
            </div>
          </form>
        </div>
      )}
    </Dialog>
  );
}
