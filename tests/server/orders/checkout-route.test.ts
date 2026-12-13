import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Redis } from "@upstash/redis";
import { POST } from "../../../src/app/api/checkout/route";

// The checkout route's rate limit: refuses a client over the limit, and
// lets the shopper through when the limit cannot be checked. The bodies
// below are invalid on purpose: a 400 shows the request got past the limit
// without reaching Postgres, InPost or Stripe.

function setEnv(t: TestContext, values: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(values)) {
    const original = process.env[key];
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

/** Redis that answers every limit check with `answer`. */
function mockRedis(t: TestContext, answer: () => Promise<unknown>) {
  const redis = new Redis({
    url: "https://redis.example.invalid",
    token: "test-token",
    enableAutoPipelining: false,
  });
  const fromEnv = t.mock.method(Redis, "fromEnv", () => redis);
  // @upstash/ratelimit picks evalsha or eval depending on the Redis host.
  const evalsha = t.mock.method(redis, "evalsha", answer);
  const evalScript = t.mock.method(redis, "eval", answer);
  const limitCalls = () =>
    evalsha.mock.callCount() + evalScript.mock.callCount();
  return { fromEnv, limitCalls };
}

function checkoutRequest(headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ attemptId: "not-a-uuid" }),
  });
}

function silenceErrors(t: TestContext) {
  return t.mock.method(console, "error", () => {});
}

test("returns 429 in Production before reading the body when the checkout limit is exceeded", async (t) => {
  setEnv(t, { VERCEL_ENV: "production" });
  const { limitCalls } = mockRedis(t, async () => [-1, 5]);
  const request = checkoutRequest({ "x-vercel-forwarded-for": "192.0.2.1" });

  const response = await POST(request);

  assert.equal(limitCalls(), 1);
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), { ok: false, code: "rate_limited" });
  assert.equal(request.bodyUsed, false);
});

test("lets the shopper through when Redis fails, and logs it", async (t) => {
  setEnv(t, { VERCEL_ENV: "production" });
  const { limitCalls } = mockRedis(t, async () => {
    throw new Error("Redis is down");
  });
  const errors = silenceErrors(t);

  const response = await POST(
    checkoutRequest({ "x-vercel-forwarded-for": "192.0.2.1" }),
  );

  assert.equal(limitCalls(), 1);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "invalid_input");
  assert.equal(
    errors.mock.calls[0]?.arguments[0],
    "Checkout rate limit skipped",
  );
});

test("lets the shopper through when Redis settings are missing", async (t) => {
  setEnv(t, { VERCEL_ENV: "production" });
  t.mock.method(Redis, "fromEnv", () => {
    throw new Error("Unable to find environment variable");
  });
  silenceErrors(t);

  const response = await POST(
    checkoutRequest({ "x-vercel-forwarded-for": "192.0.2.1" }),
  );

  assert.equal(response.status, 400);
});

test("lets the shopper through without a client address, and asks Redis nothing", async (t) => {
  setEnv(t, { VERCEL_ENV: "production" });
  const { fromEnv } = mockRedis(t, async () => [-1, 5]);
  silenceErrors(t);

  const response = await POST(checkoutRequest());

  assert.equal(fromEnv.mock.callCount(), 0);
  assert.equal(response.status, 400);
});

for (const vercelEnv of [undefined, "development", "preview"]) {
  test(`skips the limit outside Production (VERCEL_ENV=${vercelEnv})`, async (t) => {
    setEnv(t, { VERCEL_ENV: vercelEnv });
    const { fromEnv } = mockRedis(t, async () => [-1, 5]);

    const response = await POST(
      checkoutRequest({ "x-vercel-forwarded-for": "192.0.2.1" }),
    );

    assert.equal(fromEnv.mock.callCount(), 0);
    assert.equal(response.status, 400);
  });
}
