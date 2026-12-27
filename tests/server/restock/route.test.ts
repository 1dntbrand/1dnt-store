import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Redis } from "@upstash/redis";
import { POST } from "../../../src/app/api/restock/route";
import { sellOut } from "../../sell-out";

sellOut("elegant", "harness", "saddle-brown");

const restockBody = {
  email: "customer@example.com",
  collection: "elegant",
  kind: "harness",
  colour: "saddle-brown",
  size: "M",
  language: "pl",
};

function setEnv(t: TestContext, values: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(values)) {
    const original = process.env[key];
    t.after(() => {
      if (original === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = original;
      }
    });

    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

function mockRedis(t: TestContext) {
  const redis = new Redis({
    url: "https://redis.example.invalid",
    token: "test-token",
    enableAutoPipelining: false,
  });
  const fromEnv = t.mock.method(Redis, "fromEnv", () => redis);
  // @upstash/ratelimit picks evalsha or eval depending on the Redis host,
  // so both are answered with "limit exceeded".
  const evalsha = t.mock.method(redis, "evalsha", async () => [-1, 5]);
  const evalScript = t.mock.method(redis, "eval", async () => [-1, 5]);
  const limitCalls = () =>
    evalsha.mock.callCount() + evalScript.mock.callCount();
  return { fromEnv, limitCalls };
}

function restockRequest(headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/restock", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(restockBody),
  });
}

test("returns 429 in Production before reading the body or writing to Sheets when the restock limit is exceeded", async (t) => {
  setEnv(t, { VERCEL_ENV: "production" });
  const { limitCalls } = mockRedis(t);
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Unexpected network request");
  });
  const request = restockRequest({ "x-vercel-forwarded-for": "192.0.2.1" });

  const response = await POST(request);

  assert.equal(limitCalls(), 1);
  assert.equal(response.status, 429);
  assert.deepEqual(await response.json(), { ok: false, code: "rate_limited" });
  assert.equal(request.bodyUsed, false);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("fails closed in Production when the client address is missing", async (t) => {
  setEnv(t, { VERCEL_ENV: "production" });
  const { fromEnv } = mockRedis(t);
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Unexpected network request");
  });

  const response = await POST(restockRequest());

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    ok: false,
    code: "rate_limit_unavailable",
  });
  assert.equal(fromEnv.mock.callCount(), 0);
  assert.equal(fetchMock.mock.callCount(), 0);
});

for (const vercelEnv of [undefined, "development", "preview"]) {
  test(`skips the Redis limit outside Production (VERCEL_ENV=${vercelEnv}) and writes to Sheets`, async (t) => {
    setEnv(t, {
      VERCEL_ENV: vercelEnv,
      GOOGLE_SHEETS_SCRIPT_URL: "https://example.com/exec",
      GOOGLE_SHEETS_SIGNING_SECRET: "test-signing-secret",
    });
    const { fromEnv } = mockRedis(t);
    const fetchMock = t.mock.method(globalThis, "fetch", async () =>
      Response.json({ ok: true, status: "created" }),
    );

    const response = await POST(restockRequest());

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal(fromEnv.mock.callCount(), 0);
    assert.equal(fetchMock.mock.callCount(), 1);
  });
}
