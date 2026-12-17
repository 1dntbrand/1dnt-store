"use client";
import type { ReactNode } from "react";
import type { CountryCode } from "libphonenumber-js/max";
import {
  contactEmailMaxLength,
  contactNameMaxLength,
} from "@/domain/commerce/contact";
import { useStorefront } from "../storefront-context";
import {
  contactErrorText,
  contactFields,
  type ContactField,
  type ContactValues,
} from "../lib/checkout-contact";
import { companyPurchases, type BuyerType } from "../lib/checkout-company";
import type { PhoneField } from "../lib/phone-input";
import { CheckoutPhone } from "./checkout-phone";

/**
 * The contact section: who buys (for themselves or for a company, while
 * companyPurchases is on), four fields, each with its error line, and under them the company's fields
 * when there are any (children).
 */
export function CheckoutContactFields({
  id,
  values,
  onValueChange,
  phoneCountry,
  onPhoneChange,
  errorShown,
  onLeave,
  pointChosen,
  buyerType,
  onBuyerTypeChange,
  children,
}: {
  /** The form's useId, so labels and error lines stay unique. */
  id: string;
  values: ContactValues;
  onValueChange: (name: ContactField, value: string) => void;
  phoneCountry: CountryCode;
  onPhoneChange: (phone: PhoneField) => void;
  /** Whether a field's error is shown now (left or submitted, and invalid). */
  errorShown: (name: ContactField) => boolean;
  onLeave: (name: ContactField) => void;
  /** With a point chosen, Enter in the phone submits ("go"), unless the
   * company's fields follow it. */
  pointChosen: boolean;
  buyerType: BuyerType;
  onBuyerTypeChange: (type: BuyerType) => void;
  /** The company's fields, shown under the contacts. */
  children?: ReactNode;
}) {
  const t = useStorefront((state) => state.t);
  return (
    <section aria-labelledby="contactTitle">
      {/* The choice shares the title's row where the form has room for
          both, so the form is no taller for it; on a phone it takes its
          own row under the title. */}
      <div className="contact-head">
        <h3 id="contactTitle">{t("contactDetails")}</h3>
        {companyPurchases && (
          <fieldset className="buyer-switch">
            <legend className="sr-only">{t("buyerType")}</legend>
            {(["person", "company"] as const).map((type) => (
              <label key={type}>
                <input
                  type="radio"
                  name="buyerType"
                  value={type}
                  checked={buyerType === type}
                  onChange={() => onBuyerTypeChange(type)}
                />
                {t(type === "person" ? "buyerPerson" : "buyerCompany")}
              </label>
            ))}
          </fieldset>
        )}
      </div>
      <p className="field-hint">
        {t(buyerType === "company" ? "guestCheckoutCompany" : "guestCheckout")}
      </p>
      <div className="contact-fields">
        {contactFields.map((field) =>
          field.name === "phone" ? (
            <CheckoutPhone
              key={field.name}
              id={`${id}-phone`}
              country={phoneCountry}
              value={values.phone}
              invalid={errorShown("phone")}
              enterKeyHint={
                pointChosen && buyerType === "person" ? "go" : "next"
              }
              onLeave={() => onLeave("phone")}
              onChange={onPhoneChange}
            />
          ) : (
            <label
              key={field.name}
              htmlFor={`${id}-${field.name}`}
              className={field.name === "email" ? "contact-wide" : undefined}
            >
              {t(field.name)}
              <input
                id={`${id}-${field.name}`}
                name={field.name}
                type={field.type}
                autoComplete={field.autocomplete}
                enterKeyHint="next"
                maxLength={
                  field.name === "email"
                    ? contactEmailMaxLength
                    : contactNameMaxLength
                }
                required
                value={values[field.name]}
                aria-invalid={errorShown(field.name)}
                onBlur={() => onLeave(field.name)}
                aria-describedby={
                  errorShown(field.name)
                    ? `${id}-${field.name}-error`
                    : undefined
                }
                onChange={(event) =>
                  onValueChange(field.name, event.target.value)
                }
              />
              {/* The line is always there, so an error never pushes the rest
                  of the form down. */}
              <span
                id={`${id}-${field.name}-error`}
                className="field-error"
                aria-live="polite"
              >
                {errorShown(field.name) && (
                  <span className="state-in">
                    {t(contactErrorText(field.name, values))}
                  </span>
                )}
              </span>
            </label>
          ),
        )}
      </div>
      {children}
    </section>
  );
}
