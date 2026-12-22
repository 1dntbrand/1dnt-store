import { NextResponse, type NextRequest } from "next/server";
import { localizedPath } from "@/config/seo.config";
import {
  languageCookie,
  pickLanguage,
} from "@/features/storefront/lib/language";
import {
  leadsNowhere,
  notFoundPath,
  statisticsFolders,
  whenClosed,
} from "@/server/store-switch";

const statistics = statisticsFolders();

/**
 * "/" has no page of its own: it sends the visitor to their language
 * (saved choice, then Accept-Language, then the default, x-default).
 *
 * Until the store opens, Production shows only the coming-soon page, at the
 * public addresses of src/config/seo.config.ts (/pl, /en, ...); other
 * addresses are 404. Development and Preview (dev.1dnt.eu) keep the full
 * store. To open the store: set STORE_OPEN=true for Production in Vercel,
 * redeploy. Closing never blocks what finishes a paid order (store-switch.ts).
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (statistics.some((folder) => pathname.startsWith(folder)))
    return NextResponse.next();

  if (pathname === "/") {
    const language = pickLanguage(
      request.cookies.get(languageCookie)?.value,
      request.headers.get("accept-language"),
    );
    // Query and fragment travel along (Stripe's ?checkout=cancelled).
    const url = request.nextUrl.clone();
    url.pathname = localizedPath(language, "/");
    const response = NextResponse.redirect(url, 307);
    response.headers.set("Vary", "Cookie, Accept-Language");
    return response;
  }

  // An unknown first segment ("/de", "/wp-admin") is a 404 straight away.
  if (leadsNowhere(pathname))
    return NextResponse.rewrite(new URL(notFoundPath, request.url));

  const isClosed =
    process.env.VERCEL_ENV === "production" &&
    process.env.STORE_OPEN !== "true";
  if (!isClosed) return NextResponse.next();

  switch (whenClosed(pathname)) {
    case "open":
      return NextResponse.next();
    // No orders or forms while closed.
    case "closed-api":
      return NextResponse.json(
        { error: "The store is not open yet." },
        { status: 503 },
      );
    // A public page shows the placeholder in its language; the URL stays.
    case "placeholder": {
      const language = pathname.split("/")[1];
      return NextResponse.rewrite(
        new URL(`/${language}/coming-soon`, request.url),
      );
    }
    // Anything else renders the not-found page with status 404.
    case "not-found":
      return NextResponse.rewrite(new URL(notFoundPath, request.url));
  }
}

export const config = {
  // Skip build files, images, the PDFs shoppers download and the files search
  // engines and AI assistants read, which stay valid while the store is closed.
  matcher: [
    "/((?!_next/static|_next/image|assets/|forms/|documents/|icon\\.png|apple-icon\\.png|favicon\\.ico|robots\\.txt|sitemap\\.xml|llms\\.txt).*)",
  ],
};
