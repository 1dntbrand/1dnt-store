import { attachDatabasePool } from "@vercel/functions";
import pg from "pg";
import { databaseUrl } from "@/server/database";
import { errorSummary } from "@/server/http/error-summary";
import type { OrderSnapshot } from "./order-snapshot";

// ---------------------------------------------------------------------------
// Connection
// ---------------------------------------------------------------------------

let pool: pg.Pool | undefined;

// Created on first use: importing the module must not require DATABASE_URL
// (build, tests, routes that never touch orders).
const getPool = (): pg.Pool => {
  if (!pool) {
    pool = new pg.Pool({
      connectionString: databaseUrl("DATABASE_URL"),
      max: 5,
      // pg waits for a connection forever by default: a hung connection
      // would hold a shopper until Vercel stops the function. Neon wakes
      // from sleep in a few seconds.
      connectionTimeoutMillis: 10_000,
    });
    pool.on("error", (error) => {
      console.error("Postgres pool error", errorSummary(error));
    });
    // A Vercel function sleeps between requests; idle connections are closed
    // before it does, so a request after a quiet spell never gets one the
    // pooler has dropped meanwhile ("Connection terminated unexpectedly").
    // https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package
    attachDatabasePool(pool);
  }
  return pool;
};

// Runs fn in a single transaction on one pooled client.
const withTransaction = async <T>(
  fn: (client: pg.PoolClient) => Promise<T>,
): Promise<T> => {
  const client = await getPool().connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true;
    }
    throw error;
  } finally {
    client.release(broken);
  }
};

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type PaymentStatus =
  | "pending"
  | "paid"
  | "partially_refunded"
  | "refunded"
  | "expired"
  // An asynchronous payment method failed after Checkout completed.
  | "failed";

/** The statuses of an order whose payment went through, refunded or not. */
export const PAID_STATUSES = [
  "paid",
  "partially_refunded",
  "refunded",
] as const satisfies readonly PaymentStatus[];

/** Whether the order's payment went through, whatever was refunded since. */
export const isPaidStatus = (status: PaymentStatus): boolean =>
  (PAID_STATUSES as readonly PaymentStatus[]).includes(status);

export type TaskType = "sheets_sync" | "telegram";

export type StoredOrder = {
  orderId: string;
  attemptId: string;
  snapshot: OrderSnapshot;
  amountTotal: number;
  paymentStatus: PaymentStatus;
  amountRefunded: number;
  stripeSessionId: string | null;
  // Set when the payment is confirmed; refunds find the order by it.
  stripePaymentIntentId: string | null;
  paidAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  // request_fingerprint stays inside this module: callers only need the
  // conflict outcome, not the stored hash.
};

// A row as pg returns it: snake_case, jsonb already parsed, timestamptz as
// Date, integer as number.
type OrderRow = {
  order_id: string;
  attempt_id: string;
  request_fingerprint: string;
  snapshot: OrderSnapshot;
  amount_total: number;
  payment_status: PaymentStatus;
  amount_refunded: number;
  stripe_session_id: string | null;
  stripe_payment_intent_id: string | null;
  paid_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

const toStoredOrder = (row: OrderRow): StoredOrder => ({
  orderId: row.order_id,
  attemptId: row.attempt_id,
  snapshot: row.snapshot,
  amountTotal: row.amount_total,
  paymentStatus: row.payment_status,
  amountRefunded: row.amount_refunded,
  stripeSessionId: row.stripe_session_id,
  stripePaymentIntentId: row.stripe_payment_intent_id,
  paidAt: row.paid_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** The columns an order is looked up by; each is unique. */
type OrderKey = "order_id" | "attempt_id" | "stripe_payment_intent_id";

// The column name comes from the type above, never from input.
const selectOrderRow = async (
  key: OrderKey,
  value: string,
): Promise<OrderRow | null> => {
  const result = await getPool().query<OrderRow>(
    `SELECT * FROM orders WHERE ${key} = $1`,
    [value],
  );
  return result.rows[0] ?? null;
};

const selectOrder = async (
  key: OrderKey,
  value: string,
): Promise<StoredOrder | null> => {
  const row = await selectOrderRow(key, value);
  return row ? toStoredOrder(row) : null;
};

export const getOrderById = (orderId: string): Promise<StoredOrder | null> =>
  selectOrder("order_id", orderId);

// Refund events identify the payment, not the session (migration 003).
export const getOrderByPaymentIntentId = (
  paymentIntentId: string,
): Promise<StoredOrder | null> =>
  selectOrder("stripe_payment_intent_id", paymentIntentId);

export const getOrderByAttemptId = (
  attemptId: string,
): Promise<StoredOrder | null> => selectOrder("attempt_id", attemptId);

/** Reconciliation looks this far back; older pending orders are left. */
export const RECONCILE_WINDOW_DAYS = 14;

/**
 * Orders still waiting for payment that were created before olderThan:
 * their session has expired by now, so reconciliation asks Stripe how each
 * one ended. Newest first, within RECONCILE_WINDOW_DAYS, a bounded batch
 * per run. An order that stays pending for good (a refused payment, already
 * signalled; a bank transfer that never arrives) would otherwise be among
 * the oldest forever and push a freshly lost webhook out of the batch.
 */
export const listStalePendingOrders = async (
  olderThan: Date,
  limit = 50,
): Promise<StoredOrder[]> => {
  const result = await getPool().query<OrderRow>(
    `
    SELECT * FROM orders
    WHERE payment_status = 'pending'
      AND created_at < $1
      AND created_at > $1::timestamptz - make_interval(days => $3::int)
    ORDER BY created_at DESC
    LIMIT $2
    `,
    [olderThan, limit, RECONCILE_WINDOW_DAYS],
  );
  return result.rows.map(toStoredOrder);
};

/**
 * Unpaid orders of the same request (same cart, contacts, point and
 * language) under another attemptId, made before `order` but after
 * `createdAfter`: the same purchase started in another tab. Their sessions
 * may still be open; checkout closes them so one purchase is paid once.
 */
export const listEarlierTwins = async (
  requestFingerprint: string,
  order: Pick<StoredOrder, "orderId" | "createdAt">,
  createdAfter: Date,
): Promise<StoredOrder[]> => {
  const result = await getPool().query<OrderRow>(
    `
    SELECT * FROM orders
    WHERE request_fingerprint = $1
      AND order_id <> $2
      AND payment_status = 'pending'
      AND created_at < $3
      AND created_at > $4
    ORDER BY created_at
    LIMIT 10
    `,
    [requestFingerprint, order.orderId, order.createdAt, createdAfter],
  );
  return result.rows.map(toStoredOrder);
};

export type AttemptLookup =
  | { status: "none" }
  // The same attemptId was used for a different request.
  | { status: "conflict" }
  | { status: "found"; order: StoredOrder };

// A repeated checkout reads its order back only with the same request, so
// one attemptId cannot reveal or reuse another shopper's order.
export const findAttempt = async (
  attemptId: string,
  requestFingerprint: string,
): Promise<AttemptLookup> => {
  const row = await selectOrderRow("attempt_id", attemptId);
  if (!row) return { status: "none" };
  if (row.request_fingerprint !== requestFingerprint)
    return { status: "conflict" };
  return { status: "found", order: toStoredOrder(row) };
};

// ---------------------------------------------------------------------------
// Create (used by checkout)
// ---------------------------------------------------------------------------

export type CreateOrderInput = {
  attemptId: string;
  requestFingerprint: string;
  snapshot: OrderSnapshot;
};

export type CreateOrderResult =
  | { ok: true; created: boolean; order: StoredOrder }
  | { ok: false; code: "attempt_conflict" };

export const createOrReadOrder = async (
  input: CreateOrderInput,
): Promise<CreateOrderResult> => {
  const { snapshot, attemptId, requestFingerprint } = input;
  const result = await getPool().query<OrderRow>(
    `
    INSERT INTO orders
      (order_id, attempt_id, request_fingerprint, snapshot, amount_total)
    VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (attempt_id) DO NOTHING
    RETURNING *
    `,
    [snapshot.orderId, attemptId, requestFingerprint, snapshot, snapshot.total],
  );

  const created = result.rows[0];
  if (created)
    return { ok: true, created: true, order: toStoredOrder(created) };

  // The attemptId exists: the same request repeated, or another one.
  const existing = await selectOrderRow("attempt_id", attemptId);
  return existing?.request_fingerprint === requestFingerprint
    ? { ok: true, created: false, order: toStoredOrder(existing) }
    : { ok: false, code: "attempt_conflict" };
};

// ---------------------------------------------------------------------------
// Updates with a check of the current state
// ---------------------------------------------------------------------------

// Binds the Stripe Checkout session to a pending order.
// Returns false if the order is no longer pending or already has a different
// session: the caller must not open a second payment.
export const attachStripeSession = async (
  orderId: string,
  sessionId: string,
): Promise<boolean> => {
  const result = await getPool().query(
    `
    UPDATE orders SET stripe_session_id = $2, updated_at = now()
    WHERE order_id = $1
      AND payment_status = 'pending'
      AND (stripe_session_id IS NULL OR stripe_session_id = $2)
    `,
    [orderId, sessionId],
  );
  return result.rowCount === 1;
};

// Moves payment_status only if it still equals `from`. Returns false when the
// order has already moved on: a late "pending" must not overwrite "paid".
// Payment confirmation goes through markOrderPaid.
export const transitionPaymentStatus = async (input: {
  orderId: string;
  from: PaymentStatus;
  to: Exclude<PaymentStatus, "paid">;
}): Promise<boolean> => {
  const { orderId, from, to } = input;
  const result = await getPool().query(
    `
    UPDATE orders SET payment_status = $3, updated_at = now()
    WHERE order_id = $1 AND payment_status = $2
    `,
    [orderId, from, to],
  );
  return result.rowCount === 1;
};

// ---------------------------------------------------------------------------
// Stripe events: each applied once
// ---------------------------------------------------------------------------

/** Records how an event ended, in the transaction that applied it. */
type RecordOutcome = (outcome: string) => Promise<void>;

/**
 * Starts applying a Stripe event (or our own "return:"/"reconcile:" check)
 * inside the caller's transaction. null: it was recorded before, so this is
 * a repeat that changes nothing.
 */
const startEvent = async (
  client: pg.PoolClient,
  event: { eventId: string; orderId: string; eventType: string },
): Promise<RecordOutcome | null> => {
  const inserted = await client.query(
    `
    INSERT INTO stripe_events (event_id, order_id, event_type, outcome)
    VALUES ($1, $2, $3, 'processing')
    ON CONFLICT (event_id) DO NOTHING
    `,
    [event.eventId, event.orderId, event.eventType],
  );
  if (inserted.rowCount !== 1) return null;
  return async (outcome) => {
    await client.query(
      "UPDATE stripe_events SET outcome = $2 WHERE event_id = $1",
      [event.eventId, outcome],
    );
  };
};

/** The order's row, locked until the transaction ends; null if none. */
const lockOrder = async (
  client: pg.PoolClient,
  orderId: string,
): Promise<OrderRow | null> => {
  const selected = await client.query<OrderRow>(
    "SELECT * FROM orders WHERE order_id = $1 FOR UPDATE",
    [orderId],
  );
  return selected.rows[0] ?? null;
};

// ---------------------------------------------------------------------------
// Payment confirmation transaction (used by the Stripe webhook)
// ---------------------------------------------------------------------------

export type MarkOrderPaidInput = {
  eventId: string;
  eventType: string;
  orderId: string;
  sessionId: string;
  // checkout.session.completed carries it as session.payment_intent.
  paymentIntentId: string;
  amountTotal: number;
  paidAt: Date;
};

export type MarkOrderPaidResult =
  | { ok: true; outcome: "paid" | "already_paid" | "duplicate_event" }
  | {
      ok: false;
      code:
        | "order_not_found"
        | "session_mismatch"
        | "amount_mismatch"
        // Payment event for an expired or failed order.
        | "unexpected_state";
    };

export const markOrderPaid = async (
  input: MarkOrderPaidInput,
): Promise<MarkOrderPaidResult> => {
  return withTransaction(async (client): Promise<MarkOrderPaidResult> => {
    const row = await lockOrder(client, input.orderId);
    if (!row) return { ok: false, code: "order_not_found" };

    const recordOutcome = await startEvent(client, input);
    if (!recordOutcome) return { ok: true, outcome: "duplicate_event" };

    if (
      row.stripe_session_id !== null &&
      row.stripe_session_id !== input.sessionId
    ) {
      await recordOutcome("session_mismatch");
      return { ok: false, code: "session_mismatch" };
    }

    if (row.amount_total !== input.amountTotal) {
      await recordOutcome("amount_mismatch");
      return { ok: false, code: "amount_mismatch" };
    }

    if (isPaidStatus(row.payment_status)) {
      await recordOutcome("already_paid");
      return { ok: true, outcome: "already_paid" };
    }

    // Expired or failed: money for an order that can no longer be paid.
    if (row.payment_status !== "pending") {
      await recordOutcome("unexpected_state");
      return { ok: false, code: "unexpected_state" };
    }

    await client.query(
      `
      UPDATE orders
      SET payment_status = 'paid', paid_at = $2, stripe_session_id = $3,
          stripe_payment_intent_id = $4, updated_at = now()
      WHERE order_id = $1
      `,
      [input.orderId, input.paidAt, input.sessionId, input.paymentIntentId],
    );

    await enqueueTelegram(client, input.orderId);
    await requestSheetsSync(client, input.orderId);

    await recordOutcome("paid");
    return { ok: true, outcome: "paid" };
  });
};

// ---------------------------------------------------------------------------
// Refunds (used by sync-refunds.ts)
// ---------------------------------------------------------------------------

/** What a refund leaves of the payment; "paid" when every refund failed. */
export type RefundedStatus = "paid" | "partially_refunded" | "refunded";

/** What the payment's confirmed refunds mean for the order now. */
export type RefundTotals = {
  /** Stripe's total of confirmed refunds, assigned as is. */
  amountRefunded: number;
  paymentStatus: RefundedStatus;
};

export type RecordRefundInput = {
  eventId: string;
  eventType: string;
  orderId: string;
  /** Asks Stripe for the totals; called once the order is locked. */
  readTotals: () => Promise<RefundTotals>;
};

export type RecordRefundResult =
  | {
      ok: true;
      // updated: the order changed and the sheet will be rewritten.
      // unchanged: another event already brought it to this state.
      outcome: "updated" | "unchanged" | "duplicate_event";
      orderId: string;
    }
  // The order is not paid (pending, expired, failed): a person looks.
  | { ok: false; code: "unexpected_state"; orderId: string };

/**
 * Records a confirmed refund in one transaction: the event once in
 * stripe_events, the order's refund total assigned (Stripe's total, never
 * added to, so a duplicate or a late event changes nothing) with its
 * status, and the sheet row re-requested so «Оплата» shows it. The owner's
 * fulfilment status and tracking live only in the sheet, so they stay.
 * The order is locked first and Stripe is asked only then: of two events
 * for one order the second waits for the first and reads a total at least
 * as new, so an older total is never written last. If Stripe fails, the
 * transaction (and the event) is rolled back and Stripe retries.
 */
export const recordRefund = async (
  input: RecordRefundInput,
): Promise<RecordRefundResult> => {
  return withTransaction(async (client): Promise<RecordRefundResult> => {
    const row = await lockOrder(client, input.orderId);
    // It was just found by its payment: a missing row is a failure.
    if (!row) throw new Error("Refunded order not found");

    const recordOutcome = await startEvent(client, input);
    if (!recordOutcome) {
      return { ok: true, outcome: "duplicate_event", orderId: input.orderId };
    }

    if (!isPaidStatus(row.payment_status)) {
      await recordOutcome("unexpected_state");
      return { ok: false, code: "unexpected_state", orderId: input.orderId };
    }

    const totals = await input.readTotals();

    // charge.refunded and refund.updated for one refund read the same total.
    if (
      row.amount_refunded === totals.amountRefunded &&
      row.payment_status === totals.paymentStatus
    ) {
      await recordOutcome("unchanged");
      return { ok: true, outcome: "unchanged", orderId: input.orderId };
    }

    await client.query(
      `
      UPDATE orders
      SET amount_refunded = $2, payment_status = $3, updated_at = now()
      WHERE order_id = $1
      `,
      [input.orderId, totals.amountRefunded, totals.paymentStatus],
    );
    await requestSheetsSync(client, input.orderId);
    await recordOutcome("updated");
    return { ok: true, outcome: "updated", orderId: input.orderId };
  });
};

/**
 * A refund event for a payment we have no order for: kept in stripe_events
 * with no order, for a person to look at. A repeat of it changes nothing.
 */
export const recordUnmatchedRefund = async (input: {
  eventId: string;
  eventType: string;
}): Promise<void> => {
  await getPool().query(
    `
    INSERT INTO stripe_events (event_id, order_id, event_type, outcome)
    VALUES ($1, NULL, $2, 'order_not_found')
    ON CONFLICT (event_id) DO NOTHING
    `,
    [input.eventId, input.eventType],
  );
};

// ---------------------------------------------------------------------------
// Jobs (outbox). Always called inside the transaction that changes the order.
// ---------------------------------------------------------------------------

// One notification per order: UNIQUE (order_id, task_type) makes a second
// call a no-op.
const enqueueTelegram = async (
  client: pg.PoolClient,
  orderId: string,
): Promise<void> => {
  await client.query(
    `
    INSERT INTO jobs (order_id, task_type) VALUES ($1, 'telegram')
    ON CONFLICT (order_id, task_type) DO NOTHING
    `,
    [orderId],
  );
};

// The sheet row mirrors the current order state, so it is synced after
// payment and again after every refund. A new request re-arms the existing
// job and bumps its generation; the worker reads the order state at delivery
// time and marks the job sent only for the generation it claimed.
const rearmSheetsSync = `
    ON CONFLICT (order_id, task_type)
    DO UPDATE SET
      status = 'pending',
      attempts = 0,
      next_attempt_at = now(),
      locked_until = NULL,
      last_error = NULL,
      generation = jobs.generation + 1,
      updated_at = now()
`;

const requestSheetsSync = async (
  client: pg.PoolClient,
  orderId: string,
): Promise<void> => {
  await client.query(
    `
    INSERT INTO jobs (order_id, task_type) VALUES ($1, 'sheets_sync')
    ${rearmSheetsSync}
    `,
    [orderId],
  );
};

/**
 * Queues every paid order's row to be written to the sheet again from the
 * database, as after a payment: for a sheet that gained columns, or rows
 * deleted by hand. The owner's status and tracking number stay. Orders whose
 * contacts were forgotten are left out: their row could not be written.
 * Returns how many orders were queued.
 */
export const requestSheetsResync = async (
  client: Pick<pg.ClientBase, "query">,
): Promise<number> => {
  const result = await client.query(`
    INSERT INTO jobs (order_id, task_type)
    SELECT order_id, 'sheets_sync' FROM orders
    WHERE payment_status IN ('paid', 'partially_refunded', 'refunded')
      AND snapshot ? 'contact'
    ${rearmSheetsSync}
  `);
  return result.rowCount ?? 0;
};

// ---------------------------------------------------------------------------
// Job delivery (used by the jobs worker in deliver-notifications.ts)
// ---------------------------------------------------------------------------

/** A job one worker holds until `lockedUntil`. */
export type ClaimedJob = {
  // bigint column: pg returns int8 as a string so no precision is lost.
  jobId: string;
  orderId: string;
  taskType: TaskType;
  // Already counts this claim: a worker that dies mid-delivery has used
  // its attempt too.
  attempts: number;
  // The re-arm the worker took; a newer one must not be marked sent.
  generation: number;
};

export type ClaimInput = {
  now: Date;
  lockedUntil: Date;
  limit: number;
  // Only this order's jobs: the webhook delivers its own order at once.
  orderId?: string;
};

type ClaimedJobRow = {
  job_id: string;
  order_id: string;
  task_type: TaskType;
  attempts: number;
  generation: number;
};

/**
 * Claims due jobs in one statement that both picks and marks them: pending,
 * due by `now`, held by nobody (or the hold ran out), only `orderId`'s when
 * given, the longest waiting first. Each claim counts an attempt.
 *
 * FOR UPDATE SKIP LOCKED makes two workers running at once take different
 * jobs: a row another worker is claiming is skipped, not waited for, and a
 * separate SELECT then UPDATE would let both take the same row. Time comes
 * from the worker (`now`), not the database, so tests share one clock.
 */
export const claimDueJobs = async (
  input: ClaimInput,
): Promise<ClaimedJob[]> => {
  const result = await getPool().query<ClaimedJobRow>(
    `
    UPDATE jobs
    SET locked_until = $2, attempts = attempts + 1, updated_at = now()
    WHERE job_id IN (
      SELECT job_id FROM jobs
      WHERE status = 'pending'
        AND next_attempt_at <= $1
        AND (locked_until IS NULL OR locked_until < $1)
        AND ($4::text IS NULL OR order_id = $4)
      ORDER BY next_attempt_at
      LIMIT $3
      FOR UPDATE SKIP LOCKED
    )
    RETURNING job_id, order_id, task_type, attempts, generation
    `,
    [input.now, input.lockedUntil, input.limit, input.orderId ?? null],
  );
  return result.rows.map((row) => ({
    jobId: row.job_id,
    orderId: row.order_id,
    taskType: row.task_type,
    attempts: row.attempts,
    generation: row.generation,
  }));
};

// The records below apply only while the job is still pending at the
// generation the worker claimed. A requestSheetsSync that re-armed the job
// mid-delivery (a refund while the sheet was answering) bumps generation:
// the stale outcome is refused (false) and the newer state is delivered.

/** Done: sent, with Telegram's message id; the hold and the error of an
 * earlier attempt are cleared. */
export const markJobSent = async (
  job: ClaimedJob,
  resultId: string | null,
): Promise<boolean> => {
  const result = await getPool().query(
    `
    UPDATE jobs
    SET status = 'sent', result_id = $3, locked_until = NULL,
        last_error = NULL, updated_at = now()
    WHERE job_id = $1 AND generation = $2 AND status = 'pending'
    `,
    [job.jobId, job.generation, resultId],
  );
  return result.rowCount === 1;
};

/** Try again later: stays pending, released for the run after the pause. */
export const rescheduleJob = async (
  job: ClaimedJob,
  input: { error: string; nextAttemptAt: Date },
): Promise<boolean> => {
  const result = await getPool().query(
    `
    UPDATE jobs
    SET last_error = $3, next_attempt_at = $4, locked_until = NULL,
        updated_at = now()
    WHERE job_id = $1 AND generation = $2 AND status = 'pending'
    `,
    [job.jobId, job.generation, input.error, input.nextAttemptAt],
  );
  return result.rowCount === 1;
};

/**
 * Given up: failed with the reason. Only a new requestSheetsSync brings a
 * failed job back (it sets pending and a new generation).
 */
export const failJob = async (
  job: ClaimedJob,
  error: string,
): Promise<boolean> => {
  const result = await getPool().query(
    `
    UPDATE jobs
    SET status = 'failed', last_error = $3, locked_until = NULL,
        updated_at = now()
    WHERE job_id = $1 AND generation = $2 AND status = 'pending'
    `,
    [job.jobId, job.generation, error],
  );
  return result.rowCount === 1;
};

/**
 * Removes the shopper's contact (name, email, phone, and the company for a
 * VAT invoice, kept inside it) from orders that no longer need it; the rest
 * of the snapshot stays for the records:
 * - unpaid orders created before `unpaidBefore`: expired, failed, and those
 *   still pending by then (a refused payment, a payment whose end never
 *   arrived), which reconciliation stopped checking long before;
 * - paid orders, refunded or not, paid before `paidBefore`.
 * `snapshot ? 'contact'` skips orders already cleaned, so a repeated run
 * changes nothing and the count is of real removals.
 *
 * Nothing reads the contact afterwards: Stripe gets it when the session is
 * created, the sheet and Telegram right after payment, and Stripe no
 * longer accepts refunds for payments this old.
 */
export const forgetOldContacts = async ({
  unpaidBefore,
  paidBefore,
}: {
  unpaidBefore: Date;
  paidBefore: Date;
}): Promise<number> => {
  const result = await getPool().query(
    `
    UPDATE orders
    SET snapshot = snapshot - 'contact', updated_at = now()
    WHERE snapshot ? 'contact'
      AND (
        (payment_status IN ('pending', 'expired', 'failed')
            AND created_at < $1)
        OR (payment_status IN ('paid', 'partially_refunded', 'refunded')
            AND paid_at < $2)
      )
    `,
    [unpaidBefore, paidBefore],
  );
  return result.rowCount ?? 0;
};
