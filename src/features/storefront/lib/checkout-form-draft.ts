import {
  emptyCompanyValues,
  type BuyerType,
  type CompanyValues,
} from "./checkout-company";
import type { PickupPoint } from "./inpost-geowidget";

// What the shopper typed into the checkout, kept for this browser tab only.
// Stripe's cancel link reloads the page; without the draft the shopper would
// type the contacts and pick the point again. sessionStorage ends with the
// tab and never reaches the URL or the saved cart. The terms checkbox is not
// kept: the shopper accepts the terms again for every order. The result page
// clears the draft once the order is paid.

export const FORM_DRAFT_KEY = "one-identity-checkout-form";

export type CheckoutFormDraft = {
  values: { firstName: string; lastName: string; email: string; phone: string };
  /** ISO country of the phone field, e.g. "PL". */
  phoneCountry: string;
  pickupPoint: PickupPoint | null;
  /** Buying for themselves or for a company. A draft saved before
   * companies existed reads as "person". */
  buyerType: BuyerType;
  /** Kept while the shopper buys for themselves too, so switching back to
   * the company brings back what was typed. */
  company: CompanyValues;
};

const textFields = ["firstName", "lastName", "email", "phone"] as const;
const companyTextFields = Object.keys(
  emptyCompanyValues,
) as (keyof CompanyValues)[];
// Generous limits: a draft is only a convenience, the form checks the rest.
const MAX_TEXT = 300;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isText = (value: unknown): value is string =>
  typeof value === "string" && value.length <= MAX_TEXT;

function readPickupPoint(value: unknown): PickupPoint | null | undefined {
  if (value === null) return null;
  if (
    isRecord(value) &&
    isText(value.id) &&
    value.id.length > 0 &&
    isText(value.address) &&
    isText(value.description)
  ) {
    return {
      id: value.id,
      address: value.address,
      description: value.description,
    };
  }
  return undefined;
}

/** The saved draft, or null when there is none or it does not look right. */
export function readFormDraft(storage: Storage): CheckoutFormDraft | null {
  try {
    const raw = storage.getItem(FORM_DRAFT_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !isRecord(parsed.values)) return null;

    const source = parsed.values;
    if (!textFields.every((name) => isText(source[name]))) return null;
    const values = {
      firstName: source.firstName as string,
      lastName: source.lastName as string,
      email: source.email as string,
      phone: source.phone as string,
    };

    const phoneCountry = parsed.phoneCountry;
    if (typeof phoneCountry !== "string" || !/^[A-Z]{2}$/.test(phoneCountry))
      return null;

    const pickupPoint = readPickupPoint(parsed.pickupPoint);
    if (pickupPoint === undefined) return null;

    // The company part is optional: a broken one is dropped, not the draft.
    const buyerType: BuyerType =
      parsed.buyerType === "company" ? "company" : "person";
    const savedCompany = parsed.company;
    const company =
      isRecord(savedCompany) &&
      companyTextFields.every((name) => isText(savedCompany[name]))
        ? (Object.fromEntries(
            companyTextFields.map((name) => [name, savedCompany[name]]),
          ) as CompanyValues)
        : emptyCompanyValues;

    return { values, phoneCountry, pickupPoint, buyerType, company };
  } catch {
    // Blocked storage or broken JSON: start with an empty form.
    return null;
  }
}

/** Keeps the draft for this tab; a storage failure only loses the draft. */
export function saveFormDraft(
  storage: Storage,
  draft: CheckoutFormDraft,
): void {
  try {
    storage.setItem(FORM_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Blocked or full storage: the form still works, it just is not kept.
  }
}

/** Forgets the draft, e.g. once the order is paid. */
export function clearFormDraft(storage: Storage): void {
  try {
    storage.removeItem(FORM_DRAFT_KEY);
  } catch {
    // Nothing to clear when the storage is blocked.
  }
}
