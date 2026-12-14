import { clientKeyOf } from "@/server/integrations/rate-limit";
import {
  getOrderResult,
  resultDepsFor,
} from "@/server/orders/get-order-result";

// The result page asks here again while a payment is being confirmed.
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  try {
    const result = await getOrderResult(
      {
        order: params.get("order"),
        expires: params.get("expires"),
        token: params.get("token"),
      },
      resultDepsFor(clientKeyOf(request.headers)),
    );
    return Response.json(result, {
      status: result.status === "not_found" ? 404 : 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    // Postgres down: the page keeps its state and asks again later.
    return Response.json(
      { ok: false, code: "storage_error" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
