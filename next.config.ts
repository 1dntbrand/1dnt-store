import type { NextConfig } from "next";

// Sent with every response. The site is never shown inside someone else's
// frame (a framed checkout could trick a click), the browser does not guess
// content types, and other sites see only our origin, never a full URL
// (the result page link carries a signed token). The InPost map we embed
// is not affected: these rules are about who embeds us.
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

// Server operations and order pages never belong in search, whatever
// format they answer in (JSON, redirects, HTML).
const noindex = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // One 404 page for every unmatched address: the app has two root layouts
  // (src/app/[lang] for the store, src/app/(service) for the payment
  // result), so no single layout can frame it.
  experimental: { globalNotFound: true },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/api/:path*", headers: noindex },
      { source: "/checkout/:path*", headers: noindex },
    ];
  },
};

export default nextConfig;
