import { readJsonBody } from "@/server/http/read-json-body";
import {
  checkClientLimit,
  checkRestockRateLimit,
  clientKeyOf,
  rateLimitsApply,
} from "@/server/integrations/rate-limit";
import { writeRestockRequest } from "@/server/integrations/sheets";
import { parseRestockInput } from "@/server/restock/restock-input";

/**
 * 429 when this client is over the limit, otherwise null. The limit fails
 * closed: the form writes someone's email into the owner's book, so a
 * limit that cannot be checked refuses rather than lets a script through.
 */
const limitRestockRequest = async (
  request: Request,
): Promise<Response | null> => {
  const verdict = await checkClientLimit(
    checkRestockRateLimit,
    clientKeyOf(request.headers),
  );
  switch (verdict.status) {
    case "within":
      return null;
    case "over":
      return Response.json(
        { ok: false, code: "rate_limited" },
        { status: 429 },
      );
    case "unknown":
      return Response.json(
        { ok: false, code: "rate_limit_unavailable" },
        { status: 503 },
      );
  }
};

export async function POST(request: Request) {
  if (rateLimitsApply()) {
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
