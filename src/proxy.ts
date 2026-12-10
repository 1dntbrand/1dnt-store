import { NextResponse, type NextRequest } from "next/server";
import { staysOpenWhenClosed } from "@/server/store-switch";

/**
 * Until the store opens, Production shows only the coming-soon page.
 * Development and Preview (dev.1dnt.eu) keep the full store.
 * To open the store: set STORE_OPEN=true for Production in Vercel, redeploy.
 * Closing never blocks what finishes a paid order (store-switch.ts).
 */
export function proxy(request: NextRequest) {
  const isClosed =
    process.env.VERCEL_ENV === "production" &&
    process.env.STORE_OPEN !== "true";
  if (!isClosed || staysOpenWhenClosed(request.nextUrl.pathname))
    return NextResponse.next();

  // No orders or forms while closed.
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: "The store is not open yet." },
      { status: 503 },
    );
  }
  // Every page address shows the placeholder; the URL stays the same.
  return NextResponse.rewrite(new URL("/coming-soon", request.url));
}

export const config = {
  // Skip build files, images, the placeholder itself and the files search
  // engines and AI assistants read, which stay valid while the store is closed.
  matcher: [
    "/((?!_next/static|_next/image|assets/|coming-soon|icon\\.png|apple-icon\\.png|favicon\\.ico|robots\\.txt|sitemap\\.xml|llms\\.txt).*)",
  ],
};
