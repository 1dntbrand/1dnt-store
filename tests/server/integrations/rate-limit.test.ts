import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkClientLimit,
  clientKeyOf,
} from "../../../src/server/integrations/rate-limit";

test("a client within the limit, and one over it", async () => {
  assert.deepEqual(await checkClientLimit(async () => true, "192.0.2.1"), {
    status: "within",
  });
  assert.deepEqual(await checkClientLimit(async () => false, "192.0.2.1"), {
    status: "over",
  });
});

test("without a client address the limit is not asked", async () => {
  let asked = 0;
  const verdict = await checkClientLimit(async () => {
    asked += 1;
    return true;
  }, null);
  assert.deepEqual(verdict, { status: "unknown", reason: "no_client" });
  assert.equal(asked, 0);
});

test("a failing limit is reported with its error, never thrown", async () => {
  const failure = new Error("Redis is down");
  const verdict = await checkClientLimit(async () => {
    throw failure;
  }, "192.0.2.1");
  assert.deepEqual(verdict, {
    status: "unknown",
    reason: "unavailable",
    error: failure,
  });
});

test("the client is the address Vercel received the request from", () => {
  const headers = new Headers({ "x-vercel-forwarded-for": "192.0.2.1" });
  assert.equal(clientKeyOf(headers), "192.0.2.1");
  assert.equal(clientKeyOf(new Headers()), null);
});
