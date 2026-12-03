import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

/** Sliding-window limit per client key. Resolves false once the client is
 * over the limit; rejects when Redis does not answer in time. */
const checkRateLimit = async (
  name: string,
  requests: number,
  clientKey: string,
): Promise<boolean> => {
  const ratelimit = new Ratelimit({
    redis: Redis.fromEnv(),
    limiter: Ratelimit.slidingWindow(requests, "1 m"),
    prefix: `1dnt:${name}`,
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
// script opening sessions in a loop does not.
export const checkCheckoutRateLimit = (clientKey: string) =>
  checkRateLimit("checkout", 10, clientKey);
