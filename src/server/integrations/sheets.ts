import { type ProductVariant } from "@/domain/commerce/catalog";
import messages from "@/features/storefront/data/messages.json";
import {
  productTitleKey,
  variantColourLabel,
} from "@/features/storefront/lib/product-options";
import type { StoredOrder } from "@/server/orders/order-store";
import type { RestockRequest } from "@/server/restock/restock-input";
import { createHmac } from "node:crypto";
import { SettingError } from "../setting-error";
import { languageName } from "./owner-format";

type RestockWritePayload = {
  requestedAt: string;
  productLabel: string;
  email: string;
  languageLabel: string;
  variantKey: string;
};

type SheetsAction = "restock.create" | "order.upsert" | "order.locate";

type SignedSheetsRequest = {
  issuedAt: number;
  body: string;
  signature: string;
};

const dictionary: Partial<
  Record<string, Partial<Record<RestockRequest["language"], string>>>
> = messages;

const translateToRussian = (key: string): string => dictionary[key]?.ru ?? key;

const variantLabel = (variant: ProductVariant): string => {
  const title = translateToRussian(productTitleKey(variant));
  const colour = variantColourLabel(variant.colour, translateToRussian);
  const size =
    variant.kind === "leash"
      ? `${variant.size.replace(".", ",")} ${messages.mUnit.ru}`
      : variant.size;

  return [title, colour, size].join(" · ");
};

// The payment state in a word; the sums have columns of their own.
const paymentLabel = (order: StoredOrder): string => {
  switch (order.paymentStatus) {
    case "paid":
      return "Оплачено";
    case "partially_refunded":
      return "Частичный возврат";
    case "refunded":
      return "Возврат";
    default:
      throw new Error(`Order ${order.orderId} is not paid`);
  }
};

export const buildRestockWritePayload = (
  value: RestockRequest,
  requestDate: Date,
): RestockWritePayload => {
  return {
    requestedAt: requestDate.toISOString(),
    productLabel: variantLabel(value),
    email: value.email,
    languageLabel: languageName(value.language),
    variantKey: value.variantKey,
  };
};

export const signSheetsRequest = (
  action: SheetsAction,
  payload: object,
  secret: string,
  issuedAt: number,
): SignedSheetsRequest => {
  const body = JSON.stringify({ action, payload });
  const message = `${issuedAt}.${body}`;
  return {
    issuedAt,
    body,
    signature: createHmac("sha256", secret)
      .update(message, "utf8")
      .digest("base64"),
  };
};

export const signRestockRequest = (
  payload: RestockWritePayload,
  secret: string,
  issuedAt: number,
): SignedSheetsRequest =>
  signSheetsRequest("restock.create", payload, secret, issuedAt);

// Signs one action and posts it to the Apps Script web app. Returns the
// parsed JSON body, or null when Sheets is not configured, unreachable or
// answers with a non-2xx status.
const postToSheets = async (
  action: SheetsAction,
  buildPayload: (issuedAt: number) => object,
  timeoutMs: number,
): Promise<unknown> => {
  const { GOOGLE_SHEETS_SCRIPT_URL, GOOGLE_SHEETS_SIGNING_SECRET } =
    process.env;

  if (!GOOGLE_SHEETS_SCRIPT_URL || !GOOGLE_SHEETS_SIGNING_SECRET) {
    return null;
  }

  const issuedAt = Date.now();
  const signedRequest = signSheetsRequest(
    action,
    buildPayload(issuedAt),
    GOOGLE_SHEETS_SIGNING_SECRET,
    issuedAt,
  );

  try {
    const response = await fetch(GOOGLE_SHEETS_SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(signedRequest),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      return null;
    }
    return await response.json();
  } catch {
    return null;
  }
};

// The success status from a Sheets reply, or null for anything else.
const successStatus = <Status extends string>(
  result: unknown,
  allowed: readonly Status[],
): Status | null => {
  if (typeof result !== "object" || result === null) {
    return null;
  }
  const { ok, status } = result as { ok?: unknown; status?: unknown };
  return ok === true && allowed.includes(status as Status)
    ? (status as Status)
    : null;
};

export const writeRestockRequest = async (value: RestockRequest) => {
  // A customer is waiting on the restock form.
  const result = await postToSheets(
    "restock.create",
    (issuedAt) => buildRestockWritePayload(value, new Date(issuedAt)),
    15_000,
  );
  const status = successStatus(result, ["created", "duplicate"] as const);

  return status
    ? { ok: true as const, status }
    : { ok: false as const, code: "storage_error" as const };
};

// ---------------------------------------------------------------------------
// Orders sheet «Заказы»
// ---------------------------------------------------------------------------

// The site's part of a row of «Заказы», columns C–O: the order, the payment
// state and the sums. Labels are formatted here so the script stays a thin
// writer. The owner's columns A and B (status, tracking number) are not part
// of the payload.
export type OrderSheetPayload = {
  orderId: string;
  paidAt: string;
  itemsLabel: string;
  customerName: string;
  phone: string;
  email: string;
  // For a VAT invoice: the company's NIP (ten digits, to copy into the
  // invoicing system), and its name and address on three lines («Фирма»).
  // Empty when the shopper bought for themselves.
  nip: string;
  companyLabel: string;
  // The shopper's site language, so the owner can reply in it.
  languageLabel: string;
  pickupPointLabel: string;
  // The payment state in a word: «Оплачено», «Частичный возврат» or
  // «Возврат».
  paymentLabel: string;
  // The order's total and what has been refunded, in grosze: the script
  // writes them as numbers the owner can add up and sort («Сумма»,
  // «Возвращено»).
  amountTotal: number;
  amountRefunded: number;
};

export const buildOrderSheetPayload = (
  order: StoredOrder,
): OrderSheetPayload => {
  const { snapshot, orderId, paidAt } = order;
  if (!paidAt) throw new Error(`Order ${orderId} has no payment date`);
  const company = snapshot.contact.company;

  return {
    orderId,
    paidAt: paidAt.toISOString(),
    itemsLabel: snapshot.items
      .map((item) => `${variantLabel(item)} \u00d7 ${item.qty}`)
      .join("\n"),
    customerName: `${snapshot.contact.firstName} ${snapshot.contact.lastName}`,
    phone: snapshot.contact.phone,
    email: snapshot.contact.email,
    nip: company?.nip ?? "",
    companyLabel: company
      ? [company.name, company.street, company.postalCity].join("\n")
      : "",
    languageLabel: languageName(snapshot.language),
    pickupPointLabel: `${snapshot.pickupPoint.id} · ${snapshot.pickupPoint.address}`,
    paymentLabel: paymentLabel(order),
    amountTotal: order.amountTotal,
    amountRefunded: order.amountRefunded,
  };
};

/** The book's settings, named when missing: a job records "config:<NAME>"
 * and its alert says what to set, not that the book refused. */
const requireSheetsSettings = (): void => {
  for (const name of [
    "GOOGLE_SHEETS_SCRIPT_URL",
    "GOOGLE_SHEETS_SIGNING_SECRET",
  ] as const) {
    if (!process.env[name]) throw new SettingError(name);
  }
};

/** Writes the order's row. Throws a SettingError when the book's settings
 * are missing; any other failure is a storage error to retry. */
export const writeOrderRow = async (
  order: StoredOrder,
): Promise<
  | { ok: true; status: "created" | "updated" }
  | { ok: false; code: "storage_error" }
> => {
  requireSheetsSettings();
  const result = await postToSheets(
    "order.upsert",
    () => buildOrderSheetPayload(order),
    // Runs in the background. A warm Apps Script answers in 3–5 s; after an
    // idle spell it wakes up for over 30 s and still writes the row (seen on
    // dev), so the wait is generous. A timeout only means a retry, the write
    // itself is idempotent; the job's hold (3 min) covers the wait.
    60_000,
  );
  const status = successStatus(result, ["created", "updated"] as const);

  return status
    ? { ok: true as const, status }
    : { ok: false as const, code: "storage_error" as const };
};

/** Where an order's row is in «Заказы» right now. */
export type OrderRowPlace = { row: number; sheetId: number };

/**
 * Asks the book where the order's row is now; null when it is not there or
 * the book does not answer. Someone is waiting on a tapped button: a warm
 * Apps Script answers in about 3 s, a waking one took over 8 s on dev, so
 * the wait is 15 s; past it the sheet still opens, just not on the row.
 */
export const locateOrderRow = async (
  orderId: string,
): Promise<OrderRowPlace | null> => {
  const result = await postToSheets(
    "order.locate",
    () => ({ orderId }),
    15_000,
  );
  if (typeof result !== "object" || result === null) return null;
  const { ok, status, row, sheetId } = result as Record<string, unknown>;
  return ok === true &&
    status === "found" &&
    Number.isInteger(row) &&
    Number.isInteger(sheetId)
    ? { row: row as number, sheetId: sheetId as number }
    : null;
};
