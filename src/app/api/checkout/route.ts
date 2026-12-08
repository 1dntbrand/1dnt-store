import { errorSummary } from "@/server/http/error-summary";
import { readJsonBody } from "@/server/http/read-json-body";
import { checkCheckoutRateLimit } from "@/server/integrations/rate-limit";
import {
  startCheckout,
  type StartCheckoutResult,
} from "@/server/orders/start-checkout";

// The largest honest request: 99 cart rows of about 80 bytes each, plus
// contacts and the pickup point. Twice that leaves room without inviting
// large bodies.
const MAX_BODY_BYTES = 16 * 1024;

// Redis is provisioned for Production only. Decide by environment, not by
// missing variables, so a forgotten Production secret still fails closed.
const rateLimitApplies = () => process.env.VERCEL_ENV === "production";

const limitCheckoutRequest = async (
  request: Request,
): Promise<Response | null> => {
  const clientKey = request.headers.get("x-vercel-forwarded-for");

  if (!clientKey) {
    return Response.json(
      { ok: false, code: "rate_limit_unavailable" },
      { status: 503 },
    );
  }

  try {
    if (await checkCheckoutRateLimit(clientKey)) return null;

    return Response.json({ ok: false, code: "rate_limited" }, { status: 429 });
  } catch {
    return Response.json(
      { ok: false, code: "rate_limit_unavailable" },
      { status: 503 },
    );
  }
};

type FailureCode = Extract<StartCheckoutResult, { ok: false }>["code"];

// No default branch: a new failure code fails to compile until it gets a
// status here.
const statusFor = (code: FailureCode): number => {
  switch (code) {
    // The request is wrong; repeating it will not help.
    case "invalid_input":
    case "invalid_cart":
    case "invalid_variant":
    case "invalid_quantity":
      return 400;
    // A valid request that contradicts the current state.
    case "out_of_stock":
    case "quantity_limit":
    case "attempt_conflict":
    case "already_paid":
    case "attempt_closed":
      return 409;
    // The shopper chooses another pickup point.
    case "pickup_unsupported":
      return 422;
    // Stripe refused the request: our mistake, not the shopper's.
    case "stripe_rejected":
      return 502;
    case "amount_mismatch":
      return 500;
    // A temporary failure here or at InPost/Stripe: the same request can be
    // repeated.
    case "pickup_unavailable":
    case "storage_error":
    case "stripe_unavailable":
      return 503;
  }
};

export async function POST(request: Request) {
  if (rateLimitApplies()) {
    const limitResponse = await limitCheckoutRequest(request);

    if (limitResponse) return limitResponse;
  }

  const body = await readJsonBody(request, MAX_BODY_BYTES);

  if (!body) {
    return Response.json({ ok: false, code: "invalid_input" }, { status: 400 });
  }

  try {
    const result = await startCheckout(body.value);

    // The result carries only codes, the checkout URL and the result link:
    // nothing internal, so it is safe to send as it is.
    return Response.json(result, {
      status: result.ok ? 200 : statusFor(result.code),
    });
  } catch (error) {
    // The class and code only: a Postgres message can quote the order row.
    console.error("Checkout failed unexpectedly", errorSummary(error));
    return Response.json(
      { ok: false, code: "internal_error" },
      { status: 500 },
    );
  }
}
