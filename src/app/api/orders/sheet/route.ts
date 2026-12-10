import { locateOrderRow } from "@/server/integrations/sheets";
import { ordersSheetUrl } from "@/server/integrations/telegram";
import { sheetLinkTarget } from "@/server/orders/sheet-link";

// The Telegram button under an order: finds the order's row in the private
// sheet now and redirects there with the row selected (sheet-link.ts).
// Opening the sheet still needs the owner's Google access.
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  try {
    const target = await sheetLinkTarget(
      { order: params.get("order"), sig: params.get("sig") },
      { locate: locateOrderRow, sheetUrl: ordersSheetUrl },
    );
    if (!target) return new Response("Not found", { status: 404 });
    return new Response(null, {
      status: 302,
      headers: { Location: target, "Cache-Control": "no-store" },
    });
  } catch {
    // A setting is missing: nothing to open.
    console.error("Sheet link not opened");
    return new Response("Unavailable", { status: 503 });
  }
}
