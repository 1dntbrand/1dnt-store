import { createHash, timingSafeEqual } from "node:crypto";
import {
  reconcilePendingOrders,
  type ReconcileReport,
} from "./confirm-payment";
import { deliverDueJobs, type DeliveryReport } from "./deliver-notifications";
import { forgetOldContacts } from "./order-store";

// What the hourly schedule does: retries due jobs, finds out how stale
// pending orders ended (a lost webhook), and forgets old contacts. The route
// only checks who is calling and runs this.

/** Contacts of unpaid orders are kept this long after the order: past the
 * days reconciliation still asks Stripe about a pending one
 * (RECONCILE_WINDOW_DAYS), so none of them can turn paid any more. */
export const UNPAID_CONTACT_DAYS = 30;
/** Contacts of paid orders are kept this long after payment: the
 * complaint period. The privacy policy says the same. */
export const PAID_CONTACT_YEARS = 2;

/** One part of the run: its report, or that it failed. */
export type TaskResult<T> = { ok: true; report: T } | { ok: false };

export type ScheduledReport = {
  reconcile: TaskResult<ReconcileReport>;
  deliver: TaskResult<DeliveryReport>;
  forget: TaskResult<{ forgotten: number }>;
};

export type ScheduledDeps = {
  reconcile: () => Promise<ReconcileReport>;
  deliver: () => Promise<DeliveryReport>;
  forgetContacts: (cutoffs: {
    unpaidBefore: Date;
    paidBefore: Date;
  }) => Promise<number>;
  now: () => Date;
};

export const scheduledDeps: ScheduledDeps = {
  reconcile: () => reconcilePendingOrders(),
  deliver: () => deliverDueJobs(),
  forgetContacts: forgetOldContacts,
  now: () => new Date(),
};

/**
 * Whether the request comes from the Vercel schedule: its Authorization
 * header is exactly "Bearer " + CRON_SECRET. No secret means nobody is let
 * in, or an empty header would match "Bearer ".
 */
export function isAuthorizedSchedule(
  authorization: string | null,
  secret: string | undefined,
): boolean {
  if (!secret || authorization === null) return false;
  // Hashing gives both sides the same length, which timingSafeEqual
  // requires, without revealing the secret's length; the comparison then
  // takes as long for a near miss as for a wild guess.
  const given = createHash("sha256").update(authorization).digest();
  const expected = createHash("sha256").update(`Bearer ${secret}`).digest();
  return timingSafeEqual(given, expected);
}

/** Runs one part; a failure is logged by name only and reported as such. */
async function runPart<T>(
  name: keyof ScheduledReport,
  fn: () => Promise<T>,
): Promise<TaskResult<T>> {
  try {
    return { ok: true, report: await fn() };
  } catch {
    console.error("Scheduled task failed", { task: name });
    return { ok: false };
  }
}

/**
 * One scheduled run, in this order: reconciliation may turn a lost order
 * into paid and queue its jobs, delivery then takes them at once, and the
 * cleanup goes last. Each part runs even when an earlier one failed.
 */
export async function runScheduledTasks(
  deps: ScheduledDeps = scheduledDeps,
): Promise<ScheduledReport> {
  const now = deps.now();
  const unpaidBefore = new Date(
    now.getTime() - UNPAID_CONTACT_DAYS * 24 * 60 * 60_000,
  );
  const paidBefore = new Date(now);
  paidBefore.setUTCFullYear(now.getUTCFullYear() - PAID_CONTACT_YEARS);
  const reconcile = await runPart("reconcile", deps.reconcile);
  const deliver = await runPart("deliver", deps.deliver);
  const forget = await runPart("forget", async () => ({
    forgotten: await deps.forgetContacts({ unpaidBefore, paidBefore }),
  }));
  return { reconcile, deliver, forget };
}
