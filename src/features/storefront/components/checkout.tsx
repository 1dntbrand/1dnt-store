"use client";
import { CheckIcon } from "./icons";
import { parseContactPhone } from "@/domain/commerce/phone";
import type { CountryCode } from "libphonenumber-js/max";
import {
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { useStorefront } from "../storefront-context";
import { Dialog } from "./dialog";
import { CloseButton } from "./close-button";
import { phoneLayoutQuery } from "../lib/motion";
import { OrderItems, OrderTotals } from "./cart";
import { CheckoutPhone } from "./checkout-phone";
import { type PickupPoint } from "../lib/inpost-geowidget";
import { InpostPickup } from "./inpost-pickup";

const compactQuery = phoneLayoutQuery;
function subscribeToLayout(listener: () => void) {
  const query = window.matchMedia(compactQuery);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}
const compactSnapshot = () => window.matchMedia(compactQuery).matches;
const serverSnapshot = () => false;

type ContactField = "firstName" | "lastName" | "email" | "phone";
const contactFields: {
  name: ContactField;
  type: string;
  autocomplete: string;
}[] = [
  { name: "firstName", type: "text", autocomplete: "given-name" },
  { name: "lastName", type: "text", autocomplete: "family-name" },
  { name: "email", type: "email", autocomplete: "email" },
  { name: "phone", type: "tel", autocomplete: "tel" },
];

export function Checkout() {
  const { t, openDialog, closeDialog, openService, cartCount, money, total } =
    useStorefront((state) => ({
      t: state.t,
      openDialog: state.openDialog,
      closeDialog: state.closeDialog,
      openService: state.openService,
      cartCount: state.cartCount,
      money: state.money,
      total: state.pricing.grandTotal,
    }));
  const [values, setValues] = useState<Record<ContactField, string>>({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
  });
  const compact = useSyncExternalStore(
    subscribeToLayout,
    compactSnapshot,
    serverSnapshot,
  );
  const [phoneCountry, setPhoneCountry] = useState<CountryCode>("PL");
  const [reviewOpen, setReviewOpen] = useState(false);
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
  const [pickupPoint, setPickupPoint] = useState<PickupPoint | null>(null);
  // Polish consumer law: the store terms are accepted before the order.
  const [accepted, setAccepted] = useState(false);
  const consent = useRef<HTMLInputElement>(null);
  const leave = (name: ContactField) => {
    if (values[name].trim())
      setTouched((current) => new Set(current).add(name));
  };
  const showError = (name: ContactField) =>
    (submitted || touched.has(name)) && invalid(name);
  const form = useRef<HTMLFormElement>(null);
  const pickup = useRef<HTMLButtonElement>(null);
  const id = useId();
  const phone = parseContactPhone(values.phone, phoneCountry);

  function invalid(name: ContactField) {
    const value = values[name].trim();
    if (!value) return true;
    if (name === "email") return !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    if (name === "phone") return phone?.country !== phoneCountry;
    return false;
  }
  // TODO(12) Замени тестовый сценарий вызовом POST /api/checkout после 08 и 11.
  // Вход — корзина, контакты с нормализованным phone.number, pickupPointId, язык,
  // attemptId и termsAccepted: true (сервер без него не создаст заказ).
  // Выход — переход в Stripe либо понятная ошибка с возможностью повтора.
  // Проверь двойной клик, смену итоговой суммы и отмену с сохранением корзины.
  // Коды already_paid, attempt_closed и replacesAttemptId — в описании задания 12.
  function submit(event: FormEvent) {
    event.preventDefault();
    setSubmitted(true);
    const firstInvalid = contactFields.find((field) => invalid(field.name));
    if (firstInvalid) {
      form.current
        ?.querySelector<HTMLInputElement>(`[name="${firstInvalid.name}"]`)
        ?.focus();
      return;
    }
    if (!pickupPoint) {
      pickup.current?.focus();
      return;
    }
    if (!accepted) {
      consent.current?.focus();
      return;
    }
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
      form.current
        ?.querySelector<HTMLInputElement>(`[name="${next.name}"]`)
        ?.focus();
    } else if (!pickupPoint) {
      event.preventDefault();
      pickup.current?.focus();
    }
  }
  const steps = (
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
        {t("stepPayment")}
      </li>
    </ol>
  );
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
        {!compact && steps}
        <CloseButton label={t("guideClose")} onClick={closeDialog} />
      </div>
      {compact && steps}
      {cartCount === 0 ? (
        <div className="cart-empty">
          <p>{t("cartEmpty")}</p>
          <button className="btn" type="button" onClick={closeDialog}>
            {t("continueShopping")}
          </button>
        </div>
      ) : (
        <div className="checkout-layout">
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
          </aside>
          <form
            ref={form}
            className="checkout-form"
            noValidate
            onSubmit={submit}
            onKeyDown={moveOnEnter}
          >
            <section aria-labelledby="contactTitle">
              <h3 id="contactTitle">{t("contactDetails")}</h3>
              <p className="field-hint">{t("guestCheckout")}</p>
              <div className="contact-fields">
                {contactFields.map((field) =>
                  field.name === "phone" ? (
                    <CheckoutPhone
                      key={field.name}
                      id={`${id}-phone`}
                      country={phoneCountry}
                      value={values.phone}
                      invalid={showError("phone")}
                      enterKeyHint={pickupPoint ? "go" : "next"}
                      onLeave={() => leave("phone")}
                      onCountryChange={setPhoneCountry}
                      onChange={(value) =>
                        setValues((current) => ({ ...current, phone: value }))
                      }
                    />
                  ) : (
                    <label
                      key={field.name}
                      htmlFor={`${id}-${field.name}`}
                      className={
                        field.name === "email" ? "contact-wide" : undefined
                      }
                    >
                      {t(field.name)}
                      <input
                        id={`${id}-${field.name}`}
                        name={field.name}
                        type={field.type}
                        autoComplete={field.autocomplete}
                        enterKeyHint="next"
                        maxLength={field.name === "email" ? 254 : 100}
                        required
                        value={values[field.name]}
                        aria-invalid={showError(field.name)}
                        onBlur={() => leave(field.name)}
                        aria-describedby={
                          showError(field.name)
                            ? `${id}-${field.name}-error`
                            : undefined
                        }
                        onChange={(event) =>
                          setValues((current) => ({
                            ...current,
                            [field.name]: event.target.value,
                          }))
                        }
                      />
                      {/* The line is always there, so an error never pushes
                          the rest of the form down. */}
                      <span
                        id={`${id}-${field.name}-error`}
                        className="field-error"
                        aria-live="polite"
                      >
                        {showError(field.name) && (
                          <span className="state-in">
                            {t(
                              field.name === "email" && values.email.trim()
                                ? "validEmail"
                                : "requiredField",
                            )}
                          </span>
                        )}
                      </span>
                    </label>
                  ),
                )}
              </div>
            </section>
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
              <button className="btn" type="submit">
                <span>{t("continuePayment")}</span>
                <span className="checkout-payment-total">{money(total)}</span>
              </button>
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
              <p className="field-hint">{t("checkoutPreviewNotice")}</p>
            </div>
          </form>
        </div>
      )}
    </Dialog>
  );
}
