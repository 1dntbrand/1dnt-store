import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PAID_CONTACT_YEARS,
  UNPAID_CONTACT_DAYS,
  isAuthorizedSchedule,
  runScheduledTasks,
  type ScheduledDeps,
} from "../../../src/server/orders/scheduled-tasks";
import { RECONCILE_WINDOW_DAYS } from "../../../src/server/orders/order-store";

const secret = "s3cr3t-0123456789abcdef0123456789abcdef";
const now = new Date("2026-12-08T10:00:00.000Z");

// --- Who is calling -----------------------------------------------------------

test("the schedule's own header is let in", () => {
  assert.equal(isAuthorizedSchedule(`Bearer ${secret}`, secret), true);
});

test("anything else is refused", () => {
  for (const header of [
    null,
    "",
    "Bearer ",
    secret,
    `bearer ${secret}`,
    `Bearer ${secret} `,
    `Bearer ${secret.slice(0, -1)}x`,
    `Bearer ${secret}${secret}`,
    "Bearer x",
  ]) {
    assert.equal(isAuthorizedSchedule(header, secret), false, String(header));
  }
});

test("without a secret nobody is let in", () => {
  for (const missing of [undefined, ""]) {
    assert.equal(isAuthorizedSchedule("Bearer ", missing), false);
    assert.equal(isAuthorizedSchedule("Bearer undefined", missing), false);
    assert.equal(isAuthorizedSchedule(null, missing), false);
  }
});

// --- One run ----------------------------------------------------------------

function fakeTasks(
  fail: Partial<Record<"reconcile" | "deliver" | "forget", boolean>> = {},
) {
  const calls: string[] = [];
  let boundary: { unpaidBefore: Date; paidBefore: Date } | null = null;
  const deps: ScheduledDeps = {
    async reconcile() {
      calls.push("reconcile");
      if (fail.reconcile) throw new Error("Stripe unreachable: sk_test_123");
      return { checked: 2, outcomes: { expired: 2 }, failures: 0 };
    },
    async deliver() {
      calls.push("deliver");
      if (fail.deliver) throw new Error("Connection terminated");
      return { claimed: 3, outcomes: { sent: 3 }, errors: 0 };
    },
    async forgetContacts(cutoffs) {
      calls.push("forget");
      boundary = cutoffs;
      if (fail.forget) throw new Error("Connection terminated");
      return 4;
    },
    now: () => now,
  };
  return {
    deps,
    calls,
    get boundary() {
      return boundary;
    },
  };
}

test("reconcile, then deliver, then forget", async () => {
  const f = fakeTasks();
  const report = await runScheduledTasks(f.deps);
  assert.deepEqual(f.calls, ["reconcile", "deliver", "forget"]);
  assert.deepEqual(report, {
    reconcile: {
      ok: true,
      report: { checked: 2, outcomes: { expired: 2 }, failures: 0 },
    },
    deliver: {
      ok: true,
      report: { claimed: 3, outcomes: { sent: 3 }, errors: 0 },
    },
    forget: { ok: true, report: { forgotten: 4 } },
  });
});

test("unpaid contacts go after 30 days, paid ones 2 years after payment", async () => {
  const f = fakeTasks();
  await runScheduledTasks(f.deps);
  const paidBefore = new Date(now);
  paidBefore.setUTCFullYear(now.getUTCFullYear() - 2);
  assert.deepEqual(f.boundary, {
    unpaidBefore: new Date(now.getTime() - 30 * 24 * 60 * 60_000),
    paidBefore,
  });
  assert.equal(UNPAID_CONTACT_DAYS, 30);
  assert.equal(PAID_CONTACT_YEARS, 2);
});

test("one part failing does not stop the others", async (t) => {
  const errors = t.mock.method(console, "error", () => {});
  for (const part of ["reconcile", "deliver", "forget"] as const) {
    const f = fakeTasks({ [part]: true });
    const report = await runScheduledTasks(f.deps);
    assert.deepEqual(f.calls, ["reconcile", "deliver", "forget"], part);
    assert.deepEqual(report[part], { ok: false }, part);
    for (const other of ["reconcile", "deliver", "forget"] as const) {
      if (other !== part) assert.equal(report[other].ok, true, other);
    }
  }
  const logged = JSON.stringify(errors.mock.calls.map((c) => c.arguments));
  assert.ok(!logged.includes("sk_test_123"), logged);
  assert.ok(!logged.includes("Connection terminated"), logged);
});

test("an unpaid order's contacts outlive the days it may still turn paid", () => {
  // Reconciliation asks Stripe about a pending order this long; forgetting
  // its contacts earlier could leave a paid order without them.
  assert.ok(UNPAID_CONTACT_DAYS > RECONCILE_WINDOW_DAYS + 1);
});
