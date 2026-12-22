<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## About this project

The online store of ONE IDENTITY (1DNT): handmade BioThane® dog collars, leashes and harnesses, sold in Poland. Next.js App Router with Cache Components, React, TypeScript. Payments by Stripe Checkout, delivery to InPost pickup points, orders in Postgres (Neon), the owner's order book in Google Sheets (through an Apps Script), order messages in Telegram. Hosted on Vercel.

## Commands

- `npm run check` — ESLint, TypeScript and formatting. Must pass before every commit.
- `npm test` — unit tests (`node:test`).
- `npm run build` — production build.
- `npm run seo:check` — after a build: titles, headings, hreflang, robots.txt, sitemap.xml, structured data.
- `npm run db:migrate` — applies new files from `migrations/` to the database in `.env.local`.
- `npm run sheets:resync` — queues every paid order's row to be written to the orders sheet again from the database in `.env.local` (`sheets:resync:main` reads `.env.main`); the hourly schedule writes them in Production, elsewhere call `/api/tasks/notifications` by hand.

CI runs all of these on every push. Use Node 26 locally, in CI and on Vercel.

## Where things are

| What to change | Where |
| --- | --- |
| Prices, colours, sizes, what is in stock (`inStock: true/false`) | `src/domain/commerce/products.ts` — the instructions are at the top of the file |
| Set discounts | `src/domain/commerce/catalog.ts` |
| Delivery price | `src/domain/commerce/shipping.ts` |
| Store texts in all four languages | `src/features/storefront/data/messages.json` |
| Customer care, seller details, short facts above the documents | `src/features/storefront/data/services.json` |
| Terms, privacy policy, cookie policy, word for word (Polish is binding, the rest are translations) | `src/features/storefront/data/documents/` + the same documents as PDF in `public/documents/` |
| Visit statistics (Vercel Web Analytics) | `src/features/statistics/`; what they collect is described in `services.json`, change both together |
| Buying as a company (the NIP field in the checkout), off for now | `companyPurchases` in `src/features/storefront/lib/checkout-company.ts` |
| Version of the accepted terms | `TERMS_VERSION` in `src/domain/commerce/terms.ts` |
| Product photos | `public/assets/products/` + `src/features/storefront/data/product-photos.ts` (`scripts/media/import-product-photos.mjs`) |
| Search and link previews: domain, titles, share image, contacts | `src/config/seo.config.ts` (see `SEO_GUIDE.md`) |
| Store open or closed | `STORE_OPEN` environment variable (see `src/proxy.ts`) |
| The owner's order book: sheet columns, statuses, colours | `scripts/google-orders/Code.gs`: paste it into each book's Apps Script, deploy a new version of the web app, run `setupOrderBook` once; then `npm run sheets:resync` rewrites the existing rows |
| Environment variables | `.env.example` lists every one, with its purpose |

Store pages live in `src/app/[lang]/` (`/pl`, `/en`, `/ru`, `/uk`); the payment result in `src/app/(service)/`; server routes in `src/app/api/`. Server code (Stripe, InPost, Postgres, Sheets, Telegram) is in `src/server/`.

## Rules that keep the store working

- Money is integer grosze everywhere (`15000` = 150,00 zł). The server recomputes every price, discount and total from `src/domain/commerce`; it never trusts amounts from the browser.
- Product data (prices, colours, sizes, stock) lives only in `src/domain/commerce/products.ts`; rules (discounts, cart, availability checks) in the rest of `src/domain/commerce`. Reuse them in the storefront and in server code. That folder stays free of Next.js, React and server imports (ESLint enforces it).
- Keep payment, delivery and storage adapters on the server. The storefront calls them only through HTTP routes in `src/app/api/` (ESLint enforces it).
- Every text exists in all four languages (`en`, `pl`, `ru`, `uk`); tests check that `services.json` and the documents have the same structure in each.
- When the terms text in `data/documents/` changes, change its PDF and `TERMS_VERSION` too: each order stores the version the shopper accepted.
- Database changes go into a new file in `migrations/` and only add (tables, columns, constraints); never edit an applied migration. Apply them to the production database (`npm run db:migrate:main`, reads `.env.main`) before merging into `main`.
- Never commit secrets or `.env*` files other than `.env.example`.
- Paths in `staysOpenWhenClosed` (`src/server/store-switch.ts`) finish orders already paid; keep them reachable when the store is closed.
- After changing a storefront interaction, check the flow on a narrow (phone) screen and with the keyboard only.

## Branches and releases

`dev` deploys to the test site (Vercel Preview, test Stripe and test services); `main` deploys to production. Changes go to `dev` first, are checked there, then `main` is fast-forwarded to `dev`.
