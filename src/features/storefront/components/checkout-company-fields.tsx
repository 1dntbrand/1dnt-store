"use client";
import { useStorefront } from "../storefront-context";
import {
  companyErrorText,
  companyFields,
  type CompanyField,
  type CompanyValues,
} from "../lib/checkout-company";

/**
 * The company a VAT invoice is made out to, shown under the contacts when
 * the shopper buys as a company: NIP and name, then street and postcode
 * with town, in the contacts' own grid. The email and the name above stay
 * the order's contact; nothing is asked twice.
 */
export function CheckoutCompanyFields({
  id,
  values,
  onValueChange,
  errorShown,
  onLeave,
  pointChosen,
}: {
  /** The form's useId, so labels and error lines stay unique. */
  id: string;
  values: CompanyValues;
  onValueChange: (name: CompanyField, value: string) => void;
  /** Whether a field's error is shown now (left or submitted, and invalid). */
  errorShown: (name: CompanyField) => boolean;
  onLeave: (name: CompanyField) => void;
  /** With a point chosen, Enter in the last field submits ("go"). */
  pointChosen: boolean;
}) {
  const t = useStorefront((state) => state.t);
  const last = companyFields.length - 1;
  return (
    <div
      className="contact-fields company-fields"
      role="group"
      aria-label={t("buyerCompany")}
    >
      {companyFields.map((field, index) => (
        <label key={field.name} htmlFor={`${id}-${field.name}`}>
          {t(field.name)}
          <input
            id={`${id}-${field.name}`}
            name={field.name}
            type="text"
            autoComplete={field.autocomplete}
            inputMode={field.inputMode}
            spellCheck={field.name === "nip" ? false : undefined}
            enterKeyHint={index === last && pointChosen ? "go" : "next"}
            maxLength={field.maxLength}
            required
            value={values[field.name]}
            aria-invalid={errorShown(field.name)}
            onBlur={() => onLeave(field.name)}
            aria-describedby={
              errorShown(field.name) ? `${id}-${field.name}-error` : undefined
            }
            onChange={(event) => onValueChange(field.name, event.target.value)}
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
                {t(companyErrorText(field.name, values))}
              </span>
            )}
          </span>
        </label>
      ))}
    </div>
  );
}
