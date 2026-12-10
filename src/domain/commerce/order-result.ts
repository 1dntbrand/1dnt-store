// What the result page may know about an order, shared by the server
// (src/server/orders/get-order-result.ts) and the storefront. Enough for the
// shopper to see where the payment stands; nothing a stranger could use.

/** One paid cart line: the variant id and how many, nothing else. */
export type ResultLine = { id: string; qty: number };

export type OrderResult =
  | { status: "not_found" }
  | {
      status: "pending" | "paid" | "failed";
      orderId: string;
      /** In grosze. */
      total: number;
      lines: ResultLine[];
    };

/** The signed result link's query (src/server/orders/result-token.ts). */
export type ResultLink = { order: string; expires: string; token: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isResultLine = (value: unknown): value is ResultLine =>
  isRecord(value) &&
  typeof value.id === "string" &&
  Number.isInteger(value.qty) &&
  (value.qty as number) > 0;

/** Whether an answer of /api/checkout/result is an order result. */
export function isOrderResult(value: unknown): value is OrderResult {
  if (!isRecord(value)) return false;
  if (value.status === "not_found") return true;
  return (
    (value.status === "pending" ||
      value.status === "paid" ||
      value.status === "failed") &&
    typeof value.orderId === "string" &&
    typeof value.total === "number" &&
    Array.isArray(value.lines) &&
    value.lines.every(isResultLine)
  );
}
