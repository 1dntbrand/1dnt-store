import { createHmac, timingSafeEqual } from "node:crypto";
import { ORDERS_LAST_COLUMN, type OrderRowPlace } from "../integrations/sheets";
import { SettingError } from "../setting-error";

// The Telegram button under an order opens the private sheet on that
// order's row. The row is looked up when the button is tapped, not when the
// message is sent: the owner may sort or delete rows, and a stale number would
// open someone else's order. The button points at our route, signed so
// nobody can use it to probe order numbers; the route asks the book for the
// row and redirects to the sheet with that row selected.

/** The route the button opens. */
export const SHEET_LINK_PATH = "/api/orders/sheet";

const setting = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new SettingError(name);
  return value;
};

/** The link's signature: an HMAC of the order id with the server secret,
 * kept apart from result-page tokens by its own prefix. It does not
 * expire: the owner may open an order months later. */
export function signSheetLink(
  orderId: string,
  secret: string = setting("RESULT_TOKEN_SECRET"),
): string {
  return createHmac("sha256", secret)
    .update(`sheet-link.${orderId}`, "utf8")
    .digest("base64url");
}

export function verifySheetLink(
  orderId: string,
  signature: string,
  secret: string = setting("RESULT_TOKEN_SECRET"),
): boolean {
  const expected = Buffer.from(signSheetLink(orderId, secret));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The button's URL: {APP_URL}/api/orders/sheet?order=…&sig=… */
export function sheetLinkUrl(
  orderId: string,
  appUrl: string = setting("APP_URL"),
  secret?: string,
): string {
  const url = new URL(SHEET_LINK_PATH, appUrl);
  url.searchParams.set("order", orderId);
  url.searchParams.set("sig", signSheetLink(orderId, secret));
  return url.href;
}

/** The sheet opened on the order's row, the whole row selected. */
export function sheetUrlAt(sheetUrl: string, place: OrderRowPlace): string {
  const url = new URL(sheetUrl);
  const { row, sheetId } = place;
  url.hash = `gid=${sheetId}&range=A${row}:${ORDERS_LAST_COLUMN}${row}`;
  return url.href;
}

export type SheetLinkDeps = {
  locate: (orderId: string) => Promise<OrderRowPlace | null>;
  sheetUrl: () => string;
  secret?: string;
};

/**
 * Where a tapped button goes: null for a link that is not ours; otherwise
 * the sheet on the order's row, or the sheet itself when the row cannot be
 * found right now (the book is slow, the row was deleted).
 */
export async function sheetLinkTarget(
  query: { order: string | null; sig: string | null },
  deps: SheetLinkDeps,
): Promise<string | null> {
  const orderId = query.order ?? "";
  const signature = query.sig ?? "";
  if (
    !/^[\w-]{1,64}$/.test(orderId) ||
    signature.length === 0 ||
    signature.length > 128 ||
    !verifySheetLink(orderId, signature, deps.secret)
  ) {
    return null;
  }
  const sheetUrl = deps.sheetUrl();
  const place = await deps.locate(orderId).catch(() => null);
  return place ? sheetUrlAt(sheetUrl, place) : sheetUrl;
}
