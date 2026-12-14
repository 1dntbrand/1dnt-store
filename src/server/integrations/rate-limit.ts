import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

// Limits per client address, kept in Upstash Redis. Each route decides what
// a limit it cannot check means: checkout and the result page let the
// shopper through, the restock form refuses.

/**
 * Whether limits apply: Redis is provisioned for Production only. Decided
 * by the environment, not by missing variables, so a Production secret
 * that goes missing shows up instead of switching the limits off.
 */
export const rateLimitsApply = (): boolean =>
  process.env.VERCEL_ENV === "production";

/** The client a limit counts: the address Vercel received the request from. */
export const clientKeyOf = (headers: Headers): string | null =>
  headers.get("x-vercel-forwarded-for");

/** Where a client stands against a limit. */
export type LimitVerdict =
  | { status: "within" }
  | { status: "over" }
  // Not checked: no client address, or Redis failed (`error`).
  | { status: "unknown"; reason: "no_client" }
  | { status: "unknown"; reason: "unavailable"; error: unknown };

/** Checks one client against a limit; never rejects. */
export async function checkClientLimit(
  check: (clientKey: string) => Promise<boolean>,
  clientKey: string | null,
): Promise<LimitVerdict> {
  if (!clientKey) return { status: "unknown", reason: "no_client" };
  try {
    return (await check(clientKey)) ? { status: "within" } : { status: "over" };
  } catch (error) {
    return { status: "unknown", reason: "unavailable", error };
  }
}

/** Sliding-window limit per client key. Resolves false once the client is
 * over the limit; rejects when Redis does not answer within `timeoutMs`. */
const checkRateLimit = async (
  name: string,
  requests: number,
  clientKey: string,
  timeoutMs = 5_000,
): Promise<boolean> => {
  const ratelimit = new Ratelimit({
    redis: Redis.fromEnv(),
    limiter: Ratelimit.slidingWindow(requests, "1 m"),
    prefix: `1dnt:${name}`,
    timeout: timeoutMs,
  });

  const { success, reason } = await ratelimit.limit(clientKey);

  if (reason === "timeout") {
    throw new Error(`${name} rate limit check timed out`);
  }

  return success;
};

export const checkRestockRateLimit = (clientKey: string) =>
  checkRateLimit("restock", 5, clientKey);

// A shopper's retries of one attempt and a corrected form fit easily; a
// script opening sessions in a loop does not. The shopper waits on this
// check, so Redis gets two seconds, not the default five.
export const checkCheckoutRateLimit = (clientKey: string) =>
  checkRateLimit("checkout", 10, clientKey, 2_000);

// How often one client may make the result page ask Stripe about a payment
// still being confirmed. The page asks about a dozen times in its first
// minutes, and a returning visitor checks a few open orders; a script
// hammering its own pending order would spend the Stripe request limit the
// whole store shares.
export const checkResultRateLimit = (clientKey: string) =>
  checkRateLimit("result", 30, clientKey, 2_000);
