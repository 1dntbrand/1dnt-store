import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  POINTS_URL,
  shipxLookup,
  verifyPickupPoint,
  type InpostPoint,
  type PointLookup,
} from "../../../src/server/integrations/inpost";

// Trimmed real replies from the InPost points API (December 2026).
const kra01a: InpostPoint = {
  name: "KRA01A",
  status: "Operating",
  type: ["parcel_locker"],
  functions: ["parcel", "parcel_collect", "parcel_send"],
  address: { line1: "Władysława Broniewskiego 1", line2: "31-801 Kraków" },
  address_details: { post_code: "31-801" },
};
const chj03m: InpostPoint = {
  ...kra01a,
  name: "CHJ03M",
  status: "NonOperating",
};
const notFound = {
  status: 404,
  key: "point_not_found",
  error: "Point not found.",
};

const lookupOf =
  (point: InpostPoint | null): PointLookup =>
  async () =>
    point;

function quietErrors(t: TestContext) {
  return t.mock.method(console, "error", () => {});
}

function mockFetch(t: TestContext, reply: () => Promise<Response>) {
  return t.mock.method(globalThis, "fetch", reply);
}

test("an operating Polish point gives the address InPost returned", async () => {
  const asked: string[] = [];
  const result = await verifyPickupPoint("KRA01A", async (id) => {
    asked.push(id);
    return kra01a;
  });

  assert.deepEqual(asked, ["KRA01A"]);
  assert.deepEqual(result, {
    ok: true,
    point: {
      id: "KRA01A",
      country: "PL",
      type: "parcel_locker",
      address: "Władysława Broniewskiego 1, 31-801 Kraków",
    },
  });
});

test("the order keeps InPost's id and address, not anything from the browser", async () => {
  // The browser may send any spelling of the id; the snapshot uses InPost's.
  const result = await verifyPickupPoint("kra01a", lookupOf(kra01a));
  assert.equal(result.ok && result.point.id, "KRA01A");
  assert.equal(
    result.ok && result.point.address,
    "Władysława Broniewskiego 1, 31-801 Kraków",
  );
});

test("unknown, closed, foreign and non-collecting points are rejected", async () => {
  const cases: [string, InpostPoint | null][] = [
    ["unknown", null],
    ["closed", chj03m],
    [
      "foreign post code",
      { ...kra01a, address_details: { post_code: "10115" } },
    ],
    ["no parcel_collect", { ...kra01a, functions: ["parcel_send"] }],
  ];
  for (const [name, point] of cases) {
    assert.deepEqual(
      await verifyPickupPoint("X", lookupOf(point)),
      { ok: false, code: "pickup_unsupported" },
      name,
    );
  }
});

test("a timeout is a retryable error and the log holds only the id and the reason", async (t) => {
  const errors = quietErrors(t);
  const result = await verifyPickupPoint("KRA01A", async () => {
    throw new DOMException("The operation timed out.", "TimeoutError");
  });

  assert.deepEqual(result, { ok: false, code: "pickup_unavailable" });
  assert.equal(errors.mock.callCount(), 1);
  const [, details] = errors.mock.calls[0].arguments as [string, object];
  assert.deepEqual(Object.keys(details).sort(), ["error", "pointId"]);
});

test("shipxLookup asks for the encoded id with a timeout", async (t) => {
  const fetch = mockFetch(t, async () => Response.json(kra01a));

  assert.deepEqual(await shipxLookup("KRA01A/../x"), kra01a);
  const [url, init] = fetch.mock.calls[0].arguments as [string, RequestInit];
  assert.equal(url, `${POINTS_URL}/KRA01A%2F..%2Fx`);
  assert.ok(init?.signal instanceof AbortSignal);
});

test("shipxLookup reads point_not_found from the body of a 200 reply", async (t) => {
  mockFetch(t, async () => Response.json(notFound));
  assert.equal(await shipxLookup("NOPE123"), null);
});

test("an answer without the fields of a point rejects like an outage", async (t) => {
  quietErrors(t);
  for (const answer of [
    { items: [kra01a] },
    { ...kra01a, functions: undefined },
    { ...kra01a, address: { line1: "Broniewskiego 1" } },
    { ...kra01a, address_details: null },
    [],
  ]) {
    const fetch = mockFetch(t, async () => Response.json(answer));
    await assert.rejects(shipxLookup("KRA01A"), JSON.stringify(answer));
    fetch.mock.restore();
  }
  // Through the whole check: the shopper is told to try again.
  mockFetch(t, async () => Response.json({ name: "KRA01A" }));
  assert.deepEqual(await verifyPickupPoint("KRA01A", shipxLookup), {
    ok: false,
    code: "pickup_unavailable",
  });
});

test("shipxLookup rejects when InPost replies with an error status", async (t) => {
  mockFetch(t, async () => new Response("Bad gateway", { status: 502 }));
  await assert.rejects(shipxLookup("KRA01A"));
});

test("the default lookup: demo points outside Production, InPost everywhere else", async (t) => {
  quietErrors(t);
  const fetch = mockFetch(t, async () => Response.json(notFound));
  const previous = process.env.VERCEL_ENV;
  t.after(() => {
    if (previous === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = previous;
  });

  process.env.VERCEL_ENV = "preview";
  assert.deepEqual(await verifyPickupPoint("WAW-DEMO"), {
    ok: true,
    point: {
      id: "WAW-DEMO",
      country: "PL",
      type: "parcel_locker",
      address: "Adres testowy 1, 00-001 Warszawa",
    },
  });
  assert.equal(fetch.mock.callCount(), 0);

  // Production asks InPost, which does not know the demo point.
  process.env.VERCEL_ENV = "production";
  assert.deepEqual(await verifyPickupPoint("WAW-DEMO"), {
    ok: false,
    code: "pickup_unsupported",
  });
  assert.equal(fetch.mock.callCount(), 1);
});
