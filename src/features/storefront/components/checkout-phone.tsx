"use client";

import { phoneInputMaxLength } from "@/domain/commerce/phone";
import type { CountryCode } from "libphonenumber-js/max";
import {
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type InputHTMLAttributes,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { useStorefront } from "../storefront-context";
import {
  dialCode,
  editPhone,
  isCodeOnly,
  pickPhoneCountry,
  settlePhone,
  typePhone,
  type PhoneField,
} from "../lib/phone-input";
import { CountryFlag } from "./country-flag";
import { PhoneCountryPicker } from "./phone-country-picker";

function deletion(inputType: string | undefined) {
  if (!inputType?.startsWith("delete")) return undefined;
  return inputType.endsWith("Forward") ? "forward" : "back";
}

/**
 * The phone field: the country's flag, which opens the list of countries,
 * and the number with its code. Type a code and the flag follows; pick a
 * flag and the code follows.
 */
export function CheckoutPhone({
  id,
  country,
  value,
  invalid,
  enterKeyHint,
  onChange,
  onLeave,
}: {
  id: string;
  country: CountryCode;
  value: string;
  invalid: boolean;
  /** What the Enter key of a phone keyboard says: the form decides. */
  enterKeyHint?: InputHTMLAttributes<HTMLInputElement>["enterKeyHint"];
  onChange: (field: PhoneField) => void;
  /** Called when the field loses focus with a number in it. */
  onLeave?: () => void;
}) {
  const { t, language } = useStorefront((state) => ({
    t: state.t,
    language: state.language,
  }));
  const control = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const flag = useRef<HTMLButtonElement>(null);
  const [picking, setPicking] = useState(false);
  const countryName = useMemo(
    () => new Intl.DisplayNames(language, { type: "region" }).of(country),
    [language, country],
  );
  const field = { value, country };

  function type(event: ChangeEvent<HTMLInputElement>) {
    const box = event.target;
    const { cursor, ...next } = typePhone(
      box.value,
      box.selectionStart ?? box.value.length,
      field,
      deletion((event.nativeEvent as InputEvent).inputType),
    );
    // Straight into the box, before React does: it then finds its own value
    // there and leaves the cursor alone.
    box.value = next.value;
    if (document.activeElement === box) box.setSelectionRange(cursor, cursor);
    onChange(next);
  }

  // A number with its code replaces whatever is there.
  function paste(event: ClipboardEvent<HTMLInputElement>) {
    const text = event.clipboardData.getData("text").trim();
    if (!/\d/.test(text)) return;
    if (!/^(?:\+|00)/.test(text) && !isCodeOnly(value)) return;
    event.preventDefault();
    onChange(settlePhone(editPhone(text, { value: "", country })));
  }

  function leave() {
    const settled = settlePhone(field);
    if (settled.value !== value || settled.country !== country)
      onChange(settled);
    // Opening the list is not leaving yet.
    if (settled.value && !picking) onLeave?.();
  }

  /** The list goes at once: only then can the field take the focus. */
  function closeList(focusOn: RefObject<HTMLElement | null> = flag) {
    flushSync(() => setPicking(false));
    focusOn.current?.focus({ preventScroll: true });
  }

  function pick(picked: CountryCode) {
    const next = pickPhoneCountry(picked, field);
    onChange(next);
    // On to the number, unless it is already there.
    closeList(isCodeOnly(next.value) ? input : flag);
  }

  return (
    <div className="checkout-phone">
      <label htmlFor={id}>{t("phone")}</label>
      <div className="checkout-phone-control" ref={control}>
        <button
          ref={flag}
          type="button"
          className="checkout-phone-country"
          aria-haspopup="dialog"
          aria-expanded={picking}
          aria-label={`${t("phoneCountry")}: ${countryName}`}
          // The number keeps the focus until the list opens: a press on
          // the flag is not leaving the field.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setPicking(true)}
        >
          <CountryFlag country={country} />
          <span className="disclosure-chevron" aria-hidden="true" />
        </button>
        <input
          ref={input}
          id={id}
          type="tel"
          name="phone"
          autoComplete="tel"
          enterKeyHint={enterKeyHint}
          maxLength={phoneInputMaxLength}
          required
          placeholder={dialCode(country)}
          value={value}
          aria-invalid={invalid}
          aria-describedby={invalid ? `${id}-error` : undefined}
          onChange={type}
          onPaste={paste}
          onBlur={leave}
        />
        {picking && (
          <PhoneCountryPicker
            anchor={control}
            selected={country}
            onPick={pick}
            onClose={() => closeList()}
          />
        )}
      </div>
      <span id={`${id}-error`} className="field-error" aria-live="polite">
        {invalid && (
          <span className="state-in">
            {/* An empty field asks to be filled; a typed one to be fixed. */}
            {t(value.trim() ? "validPhone" : "requiredField")}
          </span>
        )}
      </span>
    </div>
  );
}
