import {
  alertsChat,
  escapeHtml,
  orderMessage,
  ordersChat,
  ordersSheetUrl,
  sendTelegramMessage,
  type SendResult,
  type TelegramMessage,
} from "../integrations/telegram";
import { code, developerAlert } from "../alerts/developer-alert";
import { errorSummary } from "../http/error-summary";
import { sheetLinkUrl } from "./sheet-link";
import { SettingError } from "../setting-error";
import { writeOrderRow } from "../integrations/sheets";
import {
  claimDueJobs,
  failJob,
  getOrderById,
  markJobSent,
  rescheduleJob,
  type ClaimInput,
  type ClaimedJob,
  type StoredOrder,
} from "./order-store";

// The jobs worker. A paid order leaves two jobs in Postgres: a Telegram
// message to the owner and the order's row in the sheet. The webhook delivers
// its own order right after answering Stripe; the schedule picks up
// whatever is still due. A job is held by one worker for a limited time,
// retried with growing pauses, and given up after MAX_ATTEMPTS with a
// signal to the developer. The order's payment status never depends on
// Telegram or Google.

/**
 * How long one worker holds a job. Well above the slowest external call
 * (the sheet waits up to 30 s), so a second worker does not take a job
 * whose first delivery is still waiting for an answer.
 */
export const LOCK_MS = 3 * 60_000;
/** After this many attempts a job is failed and the developer is told. */
export const MAX_ATTEMPTS = 10;
/** Jobs per scheduled run; one run stays well inside the function limit. */
export const BATCH_SIZE = 20;
/** First pause after a failure; it doubles with every attempt. */
export const FIRST_RETRY_MS = 60_000;
/** The longest pause between two attempts. */
export const MAX_RETRY_MS = 6 * 60 * 60_000;

export type JobOutcome =
  | "sent"
  | "retry"
  | "failed"
  // The job was re-armed while this worker delivered it: the newer
  // generation is due and will be delivered with the current state.
  | "superseded";

export type DeliveryReport = {
  claimed: number;
  outcomes: Partial<Record<JobOutcome, number>>;
  /** Jobs whose bookkeeping failed (Postgres); their hold runs out. */
  errors: number;
};

/** A sheet write as the worker needs it: done, or try again later. */
export type SheetWrite = { ok: true } | { ok: false };

/** Everything the worker touches; tests pass fakes. */
export type DeliverDeps = {
  claimJobs: (input: ClaimInput) => Promise<ClaimedJob[]>;
  readOrder: (orderId: string) => Promise<StoredOrder | null>;
  markSent: (job: ClaimedJob, resultId: string | null) => Promise<boolean>;
  reschedule: (
    job: ClaimedJob,
    input: { error: string; nextAttemptAt: Date },
  ) => Promise<boolean>;
  fail: (job: ClaimedJob, error: string) => Promise<boolean>;
  /** The owner's chat. */
  sendOrderMessage: (message: TelegramMessage) => Promise<SendResult>;
  writeSheetRow: (order: StoredOrder) => Promise<SheetWrite>;
  /** The developer's chat. */
  alertDeveloper: (text: string) => Promise<SendResult>;
  /** The order's button link: opens the sheet on its row. */
  sheetUrl: (orderId: string) => string;
  now: () => Date;
};

// Chats and the sheet URL are read when a job runs, not on import: the
// build and the tests have no Telegram variables.
export const deliverDeps: DeliverDeps = {
  claimJobs: claimDueJobs,
  readOrder: getOrderById,
  markSent: markJobSent,
  reschedule: rescheduleJob,
  fail: failJob,
  sendOrderMessage: (message) => sendTelegramMessage(message, ordersChat()),
  writeSheetRow: writeOrderRow,
  alertDeveloper: (text) => sendTelegramMessage(text, alertsChat()),
  sheetUrl: (orderId) => {
    // The sheet itself must be set: the link ends up there.
    ordersSheetUrl();
    return sheetLinkUrl(orderId);
  },
  now: () => new Date(),
};

/**
 * The pause before the next attempt. `attempts` counts the attempts made
 * so far (1 after the first failure). The pause doubles from
 * FIRST_RETRY_MS up to MAX_RETRY_MS, so an hour-long outage costs a few
 * attempts, not sixty; a pause Telegram asked for (429) is never cut short.
 */
export function retryDelayMs(
  attempts: number,
  retryAfterSeconds?: number,
): number {
  // 1 → 1 min, 2 → 2 min, 3 → 4 min…; 0 or less counts as the first.
  const backoff = Math.min(
    MAX_RETRY_MS,
    FIRST_RETRY_MS * 2 ** Math.max(0, attempts - 1),
  );
  // Telegram's own pause (429) is never cut short.
  return Math.max(backoff, (retryAfterSeconds ?? 0) * 1000);
}

const taskNames: Record<ClaimedJob["taskType"], string> = {
  telegram: "сообщение владельцу в Telegram",
  sheets_sync: "строка в книге заказов",
};

/** What a recorded failure code means and what the developer does next. */
export function describeJobFailure(error: string): {
  what: string;
  todo: string;
} {
  const [source, reason, detail] = error.split(":");
  if (source === "config") {
    return {
      what: `Не задана или неверна настройка ${reason}.`,
      todo: `Добавь ${reason} в Vercel для этого окружения и пересобери его. Задача сама не повторится: верни её, перепоставив заказ, или выполни вручную.`,
    };
  }
  if (source === "telegram" && reason === "rejected") {
    return {
      what:
        detail === "403"
          ? "Telegram отказал (403): бот заблокирован или удалён из чата."
          : `Telegram отклонил сообщение (${detail}): неверный чат или текст.`,
      todo: "Проверь, что бот есть в чате TELEGRAM_CHAT_ID и не заблокирован. Перешли заказ владельцу вручную.",
    };
  }
  if (source === "telegram") {
    return {
      what: `Telegram был недоступен все попытки, почти сутки (${reason}).`,
      todo: "Перешли заказ владельцу вручную: номер, состав и пункт есть в книге.",
    };
  }
  if (source === "sheets") {
    return {
      what: "Книга Google не принимала запись все попытки, почти сутки.",
      todo: "Проверь скрипт книги (развёртывание, доступ, квоты) и допиши строку заказа вручную.",
    };
  }
  if (source === "order_not_found") {
    return {
      what: "Задача есть, а заказа в базе нет. Так быть не должно.",
      todo: "Разберись в базе: найди задачу по номеру заказа в таблице jobs.",
    };
  }
  return {
    what: reason
      ? `Неожиданная ошибка ${reason}${detail ? ` (${detail})` : ""} в коде или в ответе сервиса.`
      : "Неожиданная ошибка в коде или в ответе сервиса.",
    todo: "Найди в логах Vercel строку «Job delivery failed» с этим заказом: там класс ошибки. На Hobby логи хранятся час.",
  };
}

/** The signal for a failed job: the order, the task, the reason and the
 * next step; no contacts, no error text. */
export function failedJobAlert(
  job: ClaimedJob,
  error: string,
  at: Date = new Date(),
): string {
  const attempts =
    job.attempts >= MAX_ATTEMPTS
      ? `${job.attempts} из ${MAX_ATTEMPTS}`
      : `${job.attempts} из ${MAX_ATTEMPTS}, повтор не поможет`;
  return developerAlert({
    severity: "error",
    title: "Задача не выполнена",
    fields: [
      ["Заказ", code(job.orderId)],
      ["Не сделано", escapeHtml(taskNames[job.taskType] ?? job.taskType)],
      ["Попытки", attempts],
      ["Код", code(error)],
    ],
    ...describeJobFailure(error),
    at,
  });
}

/**
 * What one delivery attempt gave, before anything is recorded: the
 * message id to keep, or a short error code and whether a retry can help.
 */
type Attempt =
  | { ok: true; resultId: string | null }
  | { ok: false; error: string; retry: boolean; retryAfterSeconds?: number };

/**
 * Stage A: reads the order and delivers it. Never throws: whatever goes
 * wrong here becomes a failure for deliverJob to record.
 */
async function attemptDelivery(
  job: ClaimedJob,
  deps: DeliverDeps,
): Promise<Attempt> {
  try {
    const order = await deps.readOrder(job.orderId);
    if (!order) {
      // The order will not appear by itself: no point in retrying.
      return { ok: false, error: "order_not_found", retry: false };
    }
    switch (job.taskType) {
      case "telegram": {
        // The message is built from the snapshot taken at checkout. The
        // link is read here, not above: the sheet job does not need it.
        const message = orderMessage(
          order.snapshot,
          deps.sheetUrl(order.orderId),
        );
        const sent = await deps.sendOrderMessage(message);
        if (sent.ok) {
          return { ok: true, resultId: String(sent.messageId) };
        }
        if (sent.reason === "rejected") {
          // Telegram refused for good (bad chat, blocked bot): the same
          // message would be refused again.
          return {
            ok: false,
            error: `telegram:rejected:${sent.status}`,
            retry: false,
          };
        }
        return {
          ok: false,
          error: `telegram:${sent.reason}`,
          retry: true,
          retryAfterSeconds: sent.retryAfterSeconds,
        };
      }
      case "sheets_sync": {
        const written = await deps.writeSheetRow(order);
        return written.ok
          ? { ok: true, resultId: null }
          : { ok: false, error: "sheets:storage_error", retry: true };
      }
      default:
        return { ok: false, error: "unknown_task_type", retry: false };
    }
  } catch (error) {
    // A missing variable, a dropped connection, a broken answer: all
    // temporary. A missing setting is recorded by name ("config:<NAME>"),
    // so the job says what to set; any other message is not kept: pg and
    // fetch errors can carry data and tokens.
    if (error instanceof SettingError) {
      return { ok: false, error: `config:${error.setting}`, retry: true };
    }
    // The class and machine code only, as everywhere in the logs.
    const summary = errorSummary(error);
    console.error("Job delivery failed", {
      jobId: job.jobId,
      orderId: job.orderId,
      taskType: job.taskType,
      error: summary,
    });
    return { ok: false, error: exceptionCode(summary), retry: true };
  }
}

/** "exception", or with the error's class and code: "exception:TypeError",
 * "exception:DatabaseError:57P01". A plain Error adds nothing. */
function exceptionCode(summary: { name: string; code?: string }): string {
  const parts = ["exception"];
  if (summary.name !== "Error" && /^\w{1,40}$/.test(summary.name)) {
    parts.push(summary.name);
  }
  if (summary.code) parts.push(summary.code);
  return parts.join(":");
}

/**
 * Tells the developer and never throws: the failure is already recorded,
 * and a missing alerts chat must not turn it into an error.
 */
async function alertSafely(deps: DeliverDeps, text: string): Promise<void> {
  try {
    await deps.alertDeveloper(text);
  } catch {
    // Nothing to do: the job is visible as failed in the table.
  }
}

/**
 * Delivers one claimed job and records how it went: sent, retried later,
 * or failed with one signal to the developer. A record that finds the job
 * re-armed meanwhile (false) means a newer generation will be delivered:
 * "superseded". Errors of the record itself (Postgres) are thrown: the
 * hold runs out and the job is claimed again.
 */
export async function deliverJob(
  job: ClaimedJob,
  deps: DeliverDeps = deliverDeps,
): Promise<JobOutcome> {
  const result = await attemptDelivery(job, deps);
  if (result.ok) {
    const sent = await deps.markSent(job, result.resultId);

    if (sent) {
      return "sent";
    } else {
      return "superseded";
    }
  } else if (!result.retry || job.attempts >= MAX_ATTEMPTS) {
    const fail = await deps.fail(job, result.error);

    if (!fail) {
      return "superseded";
    } else {
      await alertSafely(deps, failedJobAlert(job, result.error, deps.now()));
      return "failed";
    }
  } else {
    // Now plus the pause, both in milliseconds.
    const nextAttemptAt = new Date(
      deps.now().getTime() +
        retryDelayMs(job.attempts, result.retryAfterSeconds),
    );
    const rescheduled = await deps.reschedule(job, {
      error: result.error,
      nextAttemptAt,
    });

    if (rescheduled) {
      return "retry";
    } else {
      return "superseded";
    }
  }
}

/**
 * Claims due jobs (only `orderId`'s when given) and delivers them one
 * after another: Telegram limits how fast a bot may send. A job whose
 * record failed is counted in `errors` and the run goes on; a failed claim
 * is thrown, since nothing was done and the caller decides what to report.
 */
async function deliverClaimed(
  deps: DeliverDeps,
  limit: number,
  orderId?: string,
): Promise<DeliveryReport> {
  // One clock for the whole run: "due" and "held until" agree.
  const now = deps.now();
  const jobs = await deps.claimJobs({
    now,
    lockedUntil: new Date(now.getTime() + LOCK_MS),
    limit,
    // Only when given: the schedule's claim carries no orderId at all.
    ...(orderId === undefined ? {} : { orderId }),
  });

  const report: DeliveryReport = {
    claimed: jobs.length,
    outcomes: {},
    errors: 0,
  };
  for (const job of jobs) {
    try {
      const outcome = await deliverJob(job, deps);
      report.outcomes[outcome] = (report.outcomes[outcome] ?? 0) + 1;
    } catch (error) {
      report.errors += 1;
      console.error("Job outcome not recorded", {
        jobId: job.jobId,
        taskType: job.taskType,
        error: errorSummary(error),
      });
    }
  }
  return report;
}

/** For the schedule: whatever is due, at most `limit` jobs. */
export function deliverDueJobs(
  deps: DeliverDeps = deliverDeps,
  limit = BATCH_SIZE,
): Promise<DeliveryReport> {
  return deliverClaimed(deps, limit);
}

/**
 * For after() in the webhook and the result page: this order's jobs at
 * once, so the owner hears within seconds instead of at the next run.
 */
export function deliverOrderJobs(
  orderId: string,
  deps: DeliverDeps = deliverDeps,
): Promise<DeliveryReport> {
  return deliverClaimed(deps, BATCH_SIZE, orderId);
}

/**
 * deliverOrderJobs for after(): never throws, logs without details. If it
 * fails or the function stops first, the jobs stay pending and the
 * schedule delivers them.
 */
export async function deliverOrderJobsSafely(orderId: string): Promise<void> {
  try {
    await deliverOrderJobs(orderId);
  } catch (error) {
    console.error("Order jobs not delivered now", {
      orderId,
      error: errorSummary(error),
    });
  }
}
