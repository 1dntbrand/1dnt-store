"use client";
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
import { CheckoutPhone } from "./checkout-phone";

/** The contact section: four fields, each with its error line. */
export function CheckoutContactFields({
  id,
  values,
  onValueChange,
  phoneCountry,
  onPhoneCountryChange,
  errorShown,
  onLeave,
  pointChosen,
}: {
  /** The form's useId, so labels and error lines stay unique. */
  id: string;
  values: ContactValues;
  onValueChange: (name: ContactField, value: string) => void;
  phoneCountry: CountryCode;
  onPhoneCountryChange: (country: CountryCode) => void;
  /** Whether a field's error is shown now (left or submitted, and invalid). */
  errorShown: (name: ContactField) => boolean;
  onLeave: (name: ContactField) => void;
  /** With a point chosen, Enter in the phone submits ("go"). */
  pointChosen: boolean;
}) {
  const t = useStorefront((state) => state.t);
  return (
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
              invalid={errorShown("phone")}
              enterKeyHint={pointChosen ? "go" : "next"}
              onLeave={() => onLeave("phone")}
              onCountryChange={onPhoneCountryChange}
              onChange={(value) => onValueChange("phone", value)}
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
    </section>
  );
}
