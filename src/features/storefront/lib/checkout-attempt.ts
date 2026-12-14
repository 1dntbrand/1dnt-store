import type { CartItem } from "@/domain/commerce/catalog";
import type { CompanyDetails } from "@/domain/commerce/company";
import type { ResultLink } from "@/domain/commerce/order-result";
import type { Language } from "./catalog";
import { resultLinkFrom } from "./open-orders";

// One checkout attempt as the storefront sees it. The attemptId lives in
// sessionStorage next to a key of the data it was sent with: it survives the
// trip to Stripe and back, but never reaches the URL or the saved cart. The
// same data reuses the id, so a double click or a retry after a timeout ends
// in one order; changed data gets a new id and names the old one, so the
// server closes its unpaid session.

export const ATTEMPT_KEY = "one-identity-checkout-attempt";
export const STRIPE_CHECKOUT_ORIGIN = "https://checkout.stripe.com/";

/** What the shopper is about to send, already checked by the form. */
export type CheckoutDraft = {
  items: CartItem[];
  contact: {
    firstName: string;
    lastName: string;
    email: string;
    /** Normalized international number, e.g. "+48512345678". */
    phone: string;
    /** Only when the shopper buys as a company. */
    company?: CompanyDetails;
  };
  pickupPointId: string;
  language: Language;
};

export type SavedAttempt = { attemptId: string; key: string };

export type NextAttempt = { attemptId: string; replacesAttemptId?: string };

/** A form control the server can point at. */
export type CheckoutField =
  | "firstName"
  | "lastName"
  | "email"
  | "phone"
  | "nip"
  | "companyName"
  | "companyStreet"
  | "companyPostalCity"
  | "terms";

/** The order's result link, when the server sent one for this site. */
type OpenOrder = { resultLink?: ResultLink };

/** What the storefront does with the server's answer. */
export type CheckoutAction =
  // Open Stripe.
  | ({ type: "pay"; url: string } & OpenOrder)
  // The server's total differs from the one shown: ask before Stripe.
  | ({ type: "confirm_total"; url: string; total: number } & OpenOrder)
  // Already paid: show the result page instead of a second payment.
  | { type: "result"; url: string }
  // A temporary failure: the same request, with the same attemptId, may work.
  | { type: "retry" }
  // This attempt can no longer be paid: a new attemptId, sent once automatically.
  | { type: "new_attempt" }
  // Stock or the cart changed: the shopper fixes the cart.
  | { type: "fix_cart" }
  // The pickup point cannot take the parcel: choose another.
  | { type: "choose_pickup" }
  // The server rejected one form field.
  | { type: "field"; field: CheckoutField }
  | { type: "rate_limited" }
  // Our mistake; retrying the same request will not help.
  | { type: "error" };

/**
 * A key of the data an attempt was sent with. Equal data gives an equal key,
 * whatever the order of the cart lines.
 */
export function checkoutRequestKey(draft: CheckoutDraft): string {
  // An explicit object: the key does not depend on how the caller built the
  // draft, and new fields of CartItem or CheckoutDraft do not leak into it.
  // The id already encodes collection, kind, colour and size.
  const items = draft.items
    .map((item) => ({ id: item.id, qty: item.qty }))
    .sort((a, b) => a.id.localeCompare(b.id));

  return JSON.stringify({
    items,
    // The server trims these, so spaces around them are the same data.
    firstName: draft.contact.firstName.trim(),
    lastName: draft.contact.lastName.trim(),
    email: draft.contact.email.trim(),
    phone: draft.contact.phone,
    pickupPointId: draft.pickupPointId,
    language: draft.language,
    // Only when present, so a purchase without a company keeps its key.
    ...(draft.contact.company
      ? {
          company: {
            nip: draft.contact.company.nip,
            name: draft.contact.company.name.trim(),
            street: draft.contact.company.street.trim(),
            postalCity: draft.contact.company.postalCity.trim(),
          },
        }
      : {}),
  });
}

/**
 * The attemptId to send: the saved one for the same data, otherwise a new one
 * that replaces the saved attempt.
 */
export function nextAttempt(
  saved: SavedAttempt | null,
  key: string,
  newId: () => string,
  options: { fresh?: boolean } = {},
): NextAttempt {
  if (saved && saved.key === key && !options.fresh) {
    return { attemptId: saved.attemptId };
  }

  const newAttemptId = newId();

  if (saved) {
    return { attemptId: newAttemptId, replacesAttemptId: saved.attemptId };
  }

  return { attemptId: newAttemptId };
}

/** The saved attempt, or null when there is none or it is unreadable. */
export function readAttempt(storage: Storage): SavedAttempt | null {
  try {
    const item = storage.getItem(ATTEMPT_KEY);

    if (!item) {
      return null;
    }

    // unknown, not any: TypeScript lets us read the fields only after the
    // checks below have proved they exist.
    const parsed: unknown = JSON.parse(item);

    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "attemptId" in parsed &&
      "key" in parsed &&
      typeof parsed.attemptId === "string" &&
      typeof parsed.key === "string"
    ) {
      return { attemptId: parsed.attemptId, key: parsed.key };
    }

    return null;
  } catch {
    return null;
  }
}

/** Saves the attempt; a storage failure only costs the reuse after a reload. */
export function saveAttempt(storage: Storage, attempt: SavedAttempt): void {
  try {
    storage.setItem(ATTEMPT_KEY, JSON.stringify(attempt));
  } catch {
    // Blocked or full storage: the attempt lives for this page only, and
    // the payment still opens.
  }
}

/**
 * Forgets the attempt once its order is paid. Otherwise buying
 * the same items again in this tab would reuse the paid attempt and land on
 * its result page instead of a new payment.
 */
export function clearAttempt(storage: Storage): void {
  try {
    storage.removeItem(ATTEMPT_KEY);
  } catch {
    // Nothing to clear when the storage is blocked.
  }
}

/** Whether a link leads to this site; a broken link does not. */
function sameOrigin(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

// invalid_input names the field by its path in the request body.
const formFields: Record<string, CheckoutField> = {
  "contact.firstName": "firstName",
  "contact.lastName": "lastName",
  "contact.email": "email",
  "contact.phone": "phone",
  "contact.company.nip": "nip",
  "contact.company.name": "companyName",
  "contact.company.street": "companyStreet",
  "contact.company.postalCity": "companyPostalCity",
  termsAccepted: "terms",
};

function invalidInputAction(field: unknown): CheckoutAction {
  const path = typeof field === "string" ? field : "";
  if (path === "pickupPointId") return { type: "choose_pickup" };
  if (path.startsWith("items")) return { type: "fix_cart" };
  const control = formFields[path];
  return control ? { type: "field", field: control } : { type: "error" };
}

/** What to do with a failed checkout, by the server's code. */
function failureAction(
  answer: Record<string, unknown>,
  origin: string,
): CheckoutAction {
  switch (answer.code) {
    case "already_paid":
      // The link is signed by our server; still, never follow it elsewhere.
      return typeof answer.resultUrl === "string" &&
        sameOrigin(answer.resultUrl, origin)
        ? { type: "result", url: answer.resultUrl }
        : { type: "error" };
    case "attempt_closed":
    case "attempt_conflict":
      return { type: "new_attempt" };
    case "invalid_cart":
    case "invalid_variant":
    case "invalid_quantity":
    case "out_of_stock":
    case "quantity_limit":
      return { type: "fix_cart" };
    case "pickup_unsupported":
      return { type: "choose_pickup" };
    // Temporary failures: the same request with the same attemptId.
    case "pickup_unavailable":
    case "storage_error":
    case "stripe_unavailable":
    case "rate_limit_unavailable":
      return { type: "retry" };
    case "rate_limited":
      return { type: "rate_limited" };
    case "invalid_input":
      return invalidInputAction(answer.field);
    // stripe_rejected, amount_mismatch, internal_error and codes added
    // later: retrying will not help.
    default:
      return { type: "error" };
  }
}

/** Turns the answer of POST /api/checkout into what the storefront does. */
export function checkoutAction(
  status: number,
  body: unknown,
  context: { shownTotal: number; origin: string },
): CheckoutAction {
  // Not our route's JSON: a Vercel timeout or an outage page.
  if (typeof body !== "object" || body === null) {
    return status >= 500 ? { type: "retry" } : { type: "error" };
  }

  const answer = body as Record<string, unknown>;

  if (answer.ok === true) {
    // Never send the shopper anywhere but Stripe Checkout.
    if (
      typeof answer.checkoutUrl !== "string" ||
      !answer.checkoutUrl.startsWith(STRIPE_CHECKOUT_ORIGIN) ||
      typeof answer.total !== "number"
    ) {
      return { type: "error" };
    }

    // Kept so the storefront can learn the outcome if the shopper never
    // comes back to the result page (open-orders.ts). Without it the
    // payment still opens.
    const resultLink =
      typeof answer.resultUrl === "string"
        ? resultLinkFrom(answer.resultUrl, context.origin)
        : null;
    const order: OpenOrder = resultLink ? { resultLink } : {};

    return answer.total === context.shownTotal
      ? { type: "pay", url: answer.checkoutUrl, ...order }
      : {
          type: "confirm_total",
          url: answer.checkoutUrl,
          total: answer.total,
          ...order,
        };
  }

  return failureAction(answer, context.origin);
}
