import type { NextConfig } from "next";

// Where scripts may come from: this site and the InPost map's loader (its
// map runs in a frame of its own, under InPost's rules). Pages are static,
// so Next.js's inline scripts cannot carry a per-request nonce and inline
// stays allowed; a script injected from any other host is still refused.
// Preview adds Vercel's toolbar; `next dev` needs eval for React's error
// overlay. Styles, images, frames (InPost, YouTube) and requests are left
// open: none of them can run code here.
// https://nextjs.org/docs/app/guides/content-security-policy#without-nonces
const scriptSources = [
  "'self'",
  "'unsafe-inline'",
  "https://geowidget.inpost.pl",
  ...(process.env.VERCEL_ENV === "preview" ? ["https://vercel.live"] : []),
  ...(process.env.NODE_ENV === "development" ? ["'unsafe-eval'"] : []),
];

const contentSecurityPolicy = [
  `script-src ${scriptSources.join(" ")}`,
  // No plugins, no <base> that redirects relative links, no form posting
  // elsewhere.
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  // Never shown inside someone else's frame: a framed checkout could trick
  // a click.
  "frame-ancestors 'none'",
].join("; ");

// Sent with every response. Besides the policy above, the browser does not
// guess content types, and other sites see only our origin, never a full
// URL (the result page link carries a signed token).
const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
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
  // 75 for every picture; 90 is for the photo of the coming-soon page.
  images: { qualities: [75, 90] },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/api/:path*", headers: noindex },
      { source: "/checkout/:path*", headers: noindex },
    ];
  },
};

export default nextConfig;
