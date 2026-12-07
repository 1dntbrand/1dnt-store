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
