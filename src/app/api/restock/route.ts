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

  let input: unknown;

  try {
    const reader = request.body?.getReader();

    if (!reader) {
      throw new Error("Request body is not readable");
    }

    const chunks: Uint8Array[] = [];
    const readLimit = 4 * 1024;
    let totalBytes = 0;

    while (true) {
      const { done, value } = await reader.read();

      if (done) break;

      totalBytes += value.byteLength;

      if (totalBytes > readLimit) {
        await reader.cancel();
        throw new Error("Request body too large");
      }

      chunks.push(value);
    }

    input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return Response.json({ ok: false, code: "invalid_input" }, { status: 400 });
  }

  const parsedResult = parseRestockInput(input);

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
