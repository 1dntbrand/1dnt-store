// Signed links to an order's result page. The token is not stored: it is
// recomputed from the order, so a retried checkout gets the same link, and
// the result page checks it without a database lookup of tokens.
import { createHmac, timingSafeEqual } from "node:crypto";
/** How long a result link works, counted from order creation. */
export const RESULT_LINK_TTL_SECONDS = 30 * 24 * 60 * 60;

export function resultTokenSecret(): string {
  const secret = process.env.RESULT_TOKEN_SECRET;
  if (!secret) throw new Error("RESULT_TOKEN_SECRET is not set");
  return secret;
}

/**
 * HMAC-SHA256 of `${orderId}.${expiresAt}` with the server secret,
 * as base64url (43 characters). `expiresAt` is Unix time in seconds.
 */
export function signResultToken(
  orderId: string,
  expiresAt: number,
  secret: string = resultTokenSecret(),
): string {
  const message = `${orderId}.${expiresAt}`;
  return createHmac("sha256", secret)
    .update(message, "utf8")
    .digest("base64url");
}

/**
 * The success return URL for Stripe:
 * {appUrl}/checkout/result?order={orderId}&expires={expiresAt}&token={token}
 * Everything comes from the stored order, so a retry gets the same URL.
 */
export function resultLink(
  order: { orderId: string; createdAt: Date },
  appUrl: string,
  secret: string = resultTokenSecret(),
): string {
  const { orderId, createdAt } = order;
  const expiresAt =
    Math.floor(createdAt.getTime() / 1000) + RESULT_LINK_TTL_SECONDS;
  const token = signResultToken(orderId, expiresAt, secret);

  const url = new URL("/checkout/result", appUrl);

  url.searchParams.set("order", orderId);
  url.searchParams.set("expires", `${expiresAt}`);
  url.searchParams.set("token", token);

  return url.href;
}

/**
 * Whether a result link is ours and still valid: the token must be the
 * HMAC of this order and expiry, and the expiry must not have passed.
 * Compared in constant time, so the answer time does not leak the token.
 */
export function verifyResultToken(
  orderId: string,
  expiresAt: number,
  token: string,
  now: Date = new Date(),
  secret: string = resultTokenSecret(),
): boolean {
  if (Math.floor(now.getTime() / 1000) > expiresAt) return false;
  const expected = Buffer.from(signResultToken(orderId, expiresAt, secret));
  const given = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
