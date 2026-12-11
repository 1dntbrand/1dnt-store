import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  BATCH_SIZE,
  FIRST_RETRY_MS,
  LOCK_MS,
  MAX_ATTEMPTS,
  MAX_RETRY_MS,
  deliverDueJobs,
  deliverJob,
  deliverOrderJobs,
  retryDelayMs,
  type DeliverDeps,
  type SheetWrite,
} from "../../../src/server/orders/deliver-notifications";
import type { SendResult } from "../../../src/server/integrations/telegram";
import type {
  ClaimInput,
  ClaimedJob,
  PaymentStatus,
  StoredOrder,
  TaskType,
} from "../../../src/server/orders/order-store";
import type { OrderSnapshot } from "../../../src/server/orders/order-snapshot";
import { SettingError } from "../../../src/server/setting-error";

const start = new Date("2026-12-08T10:00:00.000Z");
const later = (ms: number) => new Date(start.getTime() + ms);
const contacts = ["Anna", "Nowak", "anna@example.com", "+48512345678"];

function order(orderId = "ord_1", status: PaymentStatus = "paid"): StoredOrder {
  return {
    orderId,
    attemptId: `att_${orderId}`,
    snapshot: {
      orderId,
      total: 28_299,
      language: "pl",
      items: [{ title: "Ошейник", variant: "Olive · S", qty: 1 }],
      pickupPoint: {
        id: "WAW01M",
        country: "PL",
        type: "parcel_locker",
        address: "Testowa 1, Warszawa",
      },
      contact: {
        firstName: "Anna",
        lastName: "Nowak",
        email: "anna@example.com",
        phone: "+48512345678",
      },
    } as unknown as OrderSnapshot,
    amountTotal: 28_299,
    paymentStatus: status,
    amountRefunded: 0,
    stripeSessionId: "cs_1",
    stripePaymentIntentId: "pi_1",
    paidAt: start,
    createdAt: start,
    updatedAt: start,
  };
}

type Row = {
  jobId: string;
  orderId: string;
  taskType: TaskType;
  status: "pending" | "sent" | "failed";
  attempts: number;
  nextAttemptAt: Date;
  lockedUntil: Date | null;
  lastError: string | null;
  resultId: string | null;
  generation: number;
};

/**
 * The jobs table in memory, with the semantics the SQL must have: a claim
 * is atomic (nothing runs between the read and the write), and every
 * update applies only to a pending job of the claimed generation.
 */
function fakeWorld(t: TestContext) {
  let clock = start;
  let nextId = 1;
  const rows: Row[] = [];
  const orders = new Map<string, StoredOrder>();
  const claims: ClaimInput[] = [];
  const telegram: string[] = [];
  const alerts: string[] = [];
  const sheetWrites: StoredOrder[] = [];
  let telegramReplies: (() => SendResult | Promise<SendResult>)[] = [];
  let sheetReplies: (() => SheetWrite | Promise<SheetWrite>)[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const errors = t.mock.method(console, "error", () => {});

  const row = (job: ClaimedJob) =>
    rows.find(
      (r) =>
        r.jobId === job.jobId &&
        r.status === "pending" &&
        r.generation === job.generation,
    );

  const deps: DeliverDeps = {
    async claimJobs(input) {
      claims.push(input);
      const due = rows
        .filter(
          (r) =>
            r.status === "pending" &&
            r.nextAttemptAt <= input.now &&
            (r.lockedUntil === null || r.lockedUntil < input.now) &&
            (input.orderId === undefined || r.orderId === input.orderId),
        )
        .sort((a, b) => a.nextAttemptAt.getTime() - b.nextAttemptAt.getTime())
        .slice(0, input.limit);
      for (const r of due) {
        r.lockedUntil = input.lockedUntil;
        r.attempts += 1;
      }
      return due.map((r) => ({
        jobId: r.jobId,
        orderId: r.orderId,
        taskType: r.taskType,
        attempts: r.attempts,
        generation: r.generation,
      }));
    },
    async readOrder(orderId) {
      const found = orders.get(orderId);
      return found ? structuredClone(found) : null;
    },
    async markSent(job, resultId) {
      const r = row(job);
      if (!r) return false;
      Object.assign(r, { status: "sent", resultId, lockedUntil: null });
      return true;
    },
    async reschedule(job, { error, nextAttemptAt }) {
      const r = row(job);
      if (!r) return false;
      Object.assign(r, { lastError: error, nextAttemptAt, lockedUntil: null });
      return true;
    },
    async fail(job, error) {
      const r = row(job);
      if (!r) return false;
      Object.assign(r, {
        status: "failed",
        lastError: error,
        lockedUntil: null,
      });
      return true;
    },
    async sendOrderMessage(message) {
      telegram.push(message.text);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        await new Promise((resolve) => setImmediate(resolve));
        const reply = telegramReplies.shift();
        return reply
          ? await reply()
          : { ok: true, messageId: 100 + telegram.length };
      } finally {
        inFlight -= 1;
      }
    },
    async writeSheetRow(o) {
      sheetWrites.push(o);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        await new Promise((resolve) => setImmediate(resolve));
        const reply = sheetReplies.shift();
        return reply ? await reply() : { ok: true };
      } finally {
        inFlight -= 1;
      }
    },
    async alertDeveloper(text) {
      alerts.push(text);
      return { ok: true, messageId: 1 };
    },
    sheetUrl: () => "https://docs.google.com/spreadsheets/d/test",
    now: () => clock,
  };

  return {
    deps,
    rows,
    orders,
    claims,
    telegram,
    alerts,
    sheetWrites,
    errors,
    get maxInFlight() {
      return maxInFlight;
    },
    setClock(at: Date) {
      clock = at;
    },
    replyTelegram(...replies: (() => SendResult | Promise<SendResult>)[]) {
      telegramReplies = replies;
    },
    replySheets(...replies: (() => SheetWrite | Promise<SheetWrite>)[]) {
      sheetReplies = replies;
    },
    /** A paid order with its two jobs, as markOrderPaid leaves them. */
    paidOrder(
      orderId = "ord_1",
      tasks: TaskType[] = ["telegram", "sheets_sync"],
    ) {
      orders.set(orderId, order(orderId));
      for (const taskType of tasks) {
        rows.push({
          jobId: String(nextId++),
          orderId,
          taskType,
          status: "pending",
          attempts: 0,
          nextAttemptAt: clock,
          lockedUntil: null,
          lastError: null,
          resultId: null,
          generation: 1,
        });
      }
    },
    job(orderId: string, taskType: TaskType) {
      const found = rows.find(
        (r) => r.orderId === orderId && r.taskType === taskType,
      );
      assert.ok(found, `${orderId} ${taskType}`);
      return found;
    },
    /** What requestSheetsSync does to an existing job. */
    rearmSheets(orderId: string) {
      const r = rows.find(
        (x) => x.orderId === orderId && x.taskType === "sheets_sync",
      );
      assert.ok(r);
      Object.assign(r, {
        status: "pending",
        attempts: 0,
        nextAttemptAt: clock,
        lockedUntil: null,
        lastError: null,
        generation: r.generation + 1,
      });
    },
  };
}

const timeout = (): SendResult => ({
  ok: false,
  retry: true,
  reason: "timeout",
});

// --- Pauses -----------------------------------------------------------------

test("the pause doubles from the first one and stops at the longest", () => {
  assert.equal(retryDelayMs(1), FIRST_RETRY_MS);
  assert.equal(retryDelayMs(2), FIRST_RETRY_MS * 2);
  assert.equal(retryDelayMs(3), FIRST_RETRY_MS * 4);
  assert.equal(retryDelayMs(40), MAX_RETRY_MS);
  assert.equal(
    retryDelayMs(MAX_ATTEMPTS),
    Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** (MAX_ATTEMPTS - 1)),
  );
});

test("Telegram's own pause is never cut short", () => {
  assert.equal(retryDelayMs(1, 600), 600_000);
  // A shorter request than our own pause does not shorten it.
  assert.equal(retryDelayMs(3, 5), FIRST_RETRY_MS * 4);
});

test("a job is held longer than the slowest external call", () => {
  assert.ok(LOCK_MS >= 2 * 60_000);
});

// --- Telegram -----------------------------------------------------------------

test("a delivered message: sent, with Telegram's message id", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["telegram"]);
  w.replyTelegram(() => ({ ok: true, messageId: 42 }));

  const report = await deliverDueJobs(w.deps);

  assert.deepEqual(report, { claimed: 1, outcomes: { sent: 1 }, errors: 0 });
  const job = w.job("ord_1", "telegram");
  assert.equal(job.status, "sent");
  assert.equal(job.resultId, "42");
  assert.equal(job.lockedUntil, null);
  assert.ok(w.telegram[0].includes("ord_1"), w.telegram[0]);
  for (const secret of contacts) assert.ok(!w.telegram[0].includes(secret));
});

test("one claim per run: held for LOCK_MS from one moment, BATCH_SIZE jobs", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder();
  await deliverDueJobs(w.deps);
  assert.equal(w.claims.length, 1);
  assert.deepEqual(w.claims[0], {
    now: start,
    lockedUntil: later(LOCK_MS),
    limit: BATCH_SIZE,
  });
});

test("a timeout waits, then the next due run delivers", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["telegram"]);
  w.replyTelegram(timeout, () => ({ ok: true, messageId: 7 }));

  assert.deepEqual(await deliverDueJobs(w.deps), {
    claimed: 1,
    outcomes: { retry: 1 },
    errors: 0,
  });
  const job = w.job("ord_1", "telegram");
  assert.equal(job.status, "pending");
  assert.equal(job.lastError, "telegram:timeout");
  assert.deepEqual(job.nextAttemptAt, later(FIRST_RETRY_MS));
  assert.equal(job.lockedUntil, null);

  // Not due yet: nothing is sent.
  w.setClock(later(FIRST_RETRY_MS - 1000));
  assert.equal((await deliverDueJobs(w.deps)).claimed, 0);
  assert.equal(w.telegram.length, 1);

  w.setClock(later(FIRST_RETRY_MS));
  assert.deepEqual((await deliverDueJobs(w.deps)).outcomes, { sent: 1 });
  assert.equal(job.status, "sent");
  assert.equal(job.resultId, "7");
  assert.equal(job.attempts, 2);
  assert.equal(w.telegram.length, 2);
});

test("a sent job is never sent again", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["telegram"]);
  await deliverDueJobs(w.deps);
  w.setClock(later(24 * 60 * 60_000));
  await deliverDueJobs(w.deps);
  await deliverOrderJobs("ord_1", w.deps);
  assert.equal(w.telegram.length, 1);
});

test("two runs at once send one message", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["telegram"]);
  const [a, b] = await Promise.all([
    deliverDueJobs(w.deps),
    deliverDueJobs(w.deps),
  ]);
  assert.equal(a.claimed + b.claimed, 1);
  assert.equal(w.telegram.length, 1);
});

test("a job held by a worker that died comes back when the hold runs out", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["telegram"]);
  // A worker claimed the job and never finished.
  await w.deps.claimJobs({ now: start, lockedUntil: later(LOCK_MS), limit: 1 });

  w.setClock(later(LOCK_MS - 1000));
  assert.equal((await deliverDueJobs(w.deps)).claimed, 0);

  w.setClock(later(LOCK_MS + 1000));
  assert.deepEqual((await deliverDueJobs(w.deps)).outcomes, { sent: 1 });
  assert.equal(w.job("ord_1", "telegram").attempts, 2);
});

test("a refusal is failed at once and the developer gets the order id", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["telegram"]);
  w.replyTelegram(() => ({
    ok: false,
    retry: false,
    reason: "rejected",
    status: 403,
  }));

  assert.deepEqual((await deliverDueJobs(w.deps)).outcomes, { failed: 1 });
  const job = w.job("ord_1", "telegram");
  assert.equal(job.status, "failed");
  assert.equal(job.lastError, "telegram:rejected:403");
  assert.equal(w.alerts.length, 1);
  assert.ok(w.alerts[0].includes("ord_1") && w.alerts[0].includes("telegram"));
  for (const secret of contacts) assert.ok(!w.alerts[0].includes(secret));
});

test("the rate limit waits as long as Telegram asked", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["telegram"]);
  w.replyTelegram(() => ({
    ok: false,
    retry: true,
    reason: "rate_limited",
    retryAfterSeconds: 900,
  }));
  await deliverDueJobs(w.deps);
  const job = w.job("ord_1", "telegram");
  assert.deepEqual(job.nextAttemptAt, later(900_000));
  assert.equal(job.lastError, "telegram:rate_limited");
});

test("the last attempt fails the job; earlier ones only wait", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["telegram"]);
  const job = w.job("ord_1", "telegram");

  job.attempts = MAX_ATTEMPTS - 2;
  w.replyTelegram(timeout, timeout);
  assert.deepEqual((await deliverDueJobs(w.deps)).outcomes, { retry: 1 });
  assert.equal(w.alerts.length, 0);

  w.setClock(job.nextAttemptAt);
  assert.deepEqual((await deliverDueJobs(w.deps)).outcomes, { failed: 1 });
  assert.equal(job.status, "failed");
  assert.equal(job.attempts, MAX_ATTEMPTS);
  assert.equal(w.alerts.length, 1);
});

test("an exception while sending is a retry, not a crash", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["telegram"]);
  w.paidOrder("ord_2", ["telegram"]);
  w.deps.sheetUrl = () => {
    throw new Error("ORDERS_SHEET_URL is not set for anna@example.com");
  };

  const report = await deliverDueJobs(w.deps);

  assert.deepEqual(report, { claimed: 2, outcomes: { retry: 2 }, errors: 0 });
  const job = w.job("ord_1", "telegram");
  assert.equal(job.status, "pending");
  assert.equal(job.lastError, "exception");
});

test("an unexpected error records its class, never its message", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["telegram"]);
  w.deps.sheetUrl = () => {
    throw new TypeError("cannot read anna@example.com");
  };
  await deliverDueJobs(w.deps);
  assert.equal(w.job("ord_1", "telegram").lastError, "exception:TypeError");
});

test("a missing setting is recorded by name, and the job waits for it", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["telegram"]);
  w.deps.sheetUrl = () => {
    throw new SettingError("ORDERS_SHEET_URL");
  };

  assert.deepEqual((await deliverDueJobs(w.deps)).outcomes, { retry: 1 });
  const job = w.job("ord_1", "telegram");
  assert.equal(job.status, "pending");
  assert.equal(job.lastError, "config:ORDERS_SHEET_URL");
});

test("an order that is not there fails its job", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["telegram"]);
  w.orders.delete("ord_1");
  assert.deepEqual((await deliverDueJobs(w.deps)).outcomes, { failed: 1 });
  assert.equal(w.job("ord_1", "telegram").lastError, "order_not_found");
  assert.equal(w.telegram.length, 0);
  assert.equal(w.alerts.length, 1);
});

test("an unreachable developer chat does not break the run", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["telegram"]);
  w.replyTelegram(() => ({
    ok: false,
    retry: false,
    reason: "rejected",
    status: 400,
  }));
  w.deps.alertDeveloper = async () => {
    throw new Error("TELEGRAM_ALERT_CHAT_ID is not set");
  };
  assert.deepEqual((await deliverDueJobs(w.deps)).outcomes, { failed: 1 });
  assert.equal(w.job("ord_1", "telegram").status, "failed");
});

test("no signal when the job was re-armed before it could be failed", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["sheets_sync"]);
  w.job("ord_1", "sheets_sync").attempts = MAX_ATTEMPTS - 1;
  w.replySheets(() => {
    w.rearmSheets("ord_1");
    return { ok: false };
  });
  assert.deepEqual((await deliverDueJobs(w.deps)).outcomes, {
    superseded: 1,
  });
  assert.equal(w.alerts.length, 0);
  assert.equal(w.job("ord_1", "sheets_sync").status, "pending");
});

test("a broken store write is counted and the run goes on", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["telegram"]);
  w.paidOrder("ord_2", ["telegram"]);
  const markSent = w.deps.markSent;
  let first = true;
  w.deps.markSent = async (job, resultId) => {
    if (first) {
      first = false;
      throw new Error("Connection terminated");
    }
    return markSent(job, resultId);
  };
  const report = await deliverDueJobs(w.deps);
  assert.deepEqual(report, { claimed: 2, outcomes: { sent: 1 }, errors: 1 });
});

test("jobs are delivered one after another", async (t) => {
  const w = fakeWorld(t);
  for (const id of ["ord_1", "ord_2", "ord_3"]) w.paidOrder(id);
  await deliverDueJobs(w.deps);
  assert.equal(w.maxInFlight, 1);
});

// --- The sheet ------------------------------------------------------------

test("Telegram down: the order still reaches the sheet", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder();
  w.replyTelegram(timeout);
  const report = await deliverDueJobs(w.deps);
  assert.deepEqual(report.outcomes, { retry: 1, sent: 1 });
  assert.equal(w.job("ord_1", "sheets_sync").status, "sent");
  assert.equal(w.sheetWrites.length, 1);
});

test("the sheet down: the order waits, and one write follows the recovery", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["sheets_sync"]);
  w.replySheets(() => ({ ok: false }));
  assert.deepEqual((await deliverDueJobs(w.deps)).outcomes, { retry: 1 });
  const job = w.job("ord_1", "sheets_sync");
  assert.equal(job.lastError, "sheets:storage_error");
  assert.equal(w.orders.get("ord_1")?.paymentStatus, "paid");

  w.setClock(job.nextAttemptAt);
  assert.deepEqual((await deliverDueJobs(w.deps)).outcomes, { sent: 1 });
  w.setClock(later(24 * 60 * 60_000));
  await deliverDueJobs(w.deps);
  assert.equal(w.sheetWrites.length, 2);
  assert.equal(job.status, "sent");
});

test("the sheet gets the order as it is at delivery time", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["sheets_sync"]);
  w.orders.get("ord_1")!.paymentStatus = "partially_refunded";
  await deliverDueJobs(w.deps);
  assert.equal(w.sheetWrites[0].paymentStatus, "partially_refunded");
});

test("a re-arm during the write is not lost", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["sheets_sync"]);
  w.replySheets(() => {
    // A refund arrives while the sheet is answering.
    w.orders.get("ord_1")!.paymentStatus = "refunded";
    w.rearmSheets("ord_1");
    return { ok: true };
  });

  assert.deepEqual((await deliverDueJobs(w.deps)).outcomes, {
    superseded: 1,
  });
  const job = w.job("ord_1", "sheets_sync");
  assert.equal(job.status, "pending");
  assert.equal(job.generation, 2);

  assert.deepEqual((await deliverDueJobs(w.deps)).outcomes, { sent: 1 });
  assert.equal(w.sheetWrites[1].paymentStatus, "refunded");
  assert.equal(job.status, "sent");
});

// --- One order --------------------------------------------------------------

test("the webhook's delivery takes only its own order", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1");
  w.paidOrder("ord_2");
  const report = await deliverOrderJobs("ord_2", w.deps);
  assert.equal(report.claimed, 2);
  assert.equal(w.claims[0].orderId, "ord_2");
  assert.equal(w.job("ord_1", "telegram").status, "pending");
  assert.equal(w.job("ord_2", "telegram").status, "sent");
  assert.equal(w.job("ord_2", "sheets_sync").status, "sent");
});

test("deliverJob reports the outcome of one claimed job", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["telegram"]);
  const [job] = await w.deps.claimJobs({
    now: start,
    lockedUntil: later(LOCK_MS),
    limit: 1,
  });
  assert.equal(await deliverJob(job, w.deps), "sent");
});

test("logs carry no contacts and no raw errors", async (t) => {
  const w = fakeWorld(t);
  w.paidOrder("ord_1", ["telegram"]);
  w.deps.sendOrderMessage = async () => {
    throw new Error("socket hang up for anna@example.com");
  };
  await deliverDueJobs(w.deps);
  const logged = JSON.stringify(w.errors.mock.calls.map((c) => c.arguments));
  for (const secret of [...contacts, "socket hang up"]) {
    assert.ok(!logged.includes(secret), secret);
  }
});
