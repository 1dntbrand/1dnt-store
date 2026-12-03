import { readJsonBody } from "@/server/http/read-json-body";
import { checkRestockRateLimit } from "@/server/integrations/rate-limit";
import { writeRestockRequest } from "@/server/integrations/sheets";
import { parseRestockInput } from "@/server/restock/restock-input";

// Redis is provisioned for Production only. Decide by environment, not by
// missing variables, so a forgotten Production secret still fails closed.
const rateLimitApplies = () => process.env.VERCEL_ENV === "production";

const limitRestockRequest = async (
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
    if (await checkRestockRateLimit(clientKey)) return null;

    return Response.json({ ok: false, code: "rate_limited" }, { status: 429 });
  } catch {
    return Response.json(
      { ok: false, code: "rate_limit_unavailable" },
      { status: 503 },
    );
  }
};

export async function POST(request: Request) {
  if (rateLimitApplies()) {
    const limitResponse = await limitRestockRequest(request);

    if (limitResponse) return limitResponse;
  }

  const body = await readJsonBody(request, 4 * 1024);

  if (!body) {
    return Response.json({ ok: false, code: "invalid_input" }, { status: 400 });
  }

  const parsedResult = parseRestockInput(body.value);

  if (!parsedResult.ok) {
    const status = parsedResult.code === "already_available" ? 409 : 400;
    return Response.json(parsedResult, { status });
  }

  const writeResult = await writeRestockRequest(parsedResult.value);

  if (!writeResult.ok) {
    return Response.json({ ok: false, code: "storage_error" }, { status: 503 });
  }

  return Response.json({ ok: true }, { status: 200 });
}
