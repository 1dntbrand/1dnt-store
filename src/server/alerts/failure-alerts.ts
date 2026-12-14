import {
  alertsChat,
  escapeHtml,
  sendTelegramMessage,
  type SendResult,
} from "../integrations/telegram";
import { code, developerAlert } from "./developer-alert";

// Failures nobody would see otherwise: checkout turning shoppers away, or a
// part of the hourly run failing. The logs are kept for an hour on Vercel's
// Hobby plan, so a broken Stripe setting or a changed InPost API would go
// unnoticed until a shopper writes. The developer's chat gets one signal,
// then nothing about the same failure for a while; a temporary failure is
// signalled only once it repeats.

/** When a failure is worth a signal. */
export type AlertRule = {
  /** How many times it must happen within `withinMs`. */
  repeats: number;
  withinMs: number;
  /** After a signal, the same failure stays quiet this long. */
  quietMs: number;
};

/**
 * Remembers recent failures, in this instance only: Vercel reuses an
 * instance for many requests, so this holds back repeats, while a new
 * instance may signal once more. No I/O.
 */
export class AlertGate {
  private readonly seen = new Map<string, number[]>();
  private readonly quietUntil = new Map<string, number>();

  /** Records one failure; true when it should be signalled now. */
  record(key: string, at: number, rule: AlertRule): boolean {
    if ((this.quietUntil.get(key) ?? 0) > at) return false;
    const recent = [...(this.seen.get(key) ?? []), at].filter(
      (time) => at - time < rule.withinMs,
    );
    if (recent.length < rule.repeats) {
      this.seen.set(key, recent);
      return false;
    }
    this.seen.delete(key);
    this.quietUntil.set(key, at + rule.quietMs);
    return true;
  }
}

const MINUTE = 60_000;

// Our mistake or a wrong setting: every shopper meets it, one is enough.
const broken: AlertRule = {
  repeats: 1,
  withinMs: MINUTE,
  quietMs: 30 * MINUTE,
};
// A service that did not answer: worth a signal once it keeps failing.
const outage: AlertRule = {
  repeats: 3,
  withinMs: 10 * MINUTE,
  quietMs: 30 * MINUTE,
};

const checkoutFailures = {
  stripe_rejected: {
    rule: broken,
    what: "Stripe отказывается открывать страницу оплаты: покупатели не могут заплатить. Повтор не поможет.",
    todo: "Открой в Stripe Workbench → Logs последний отказ на создание Checkout Session: там причина (ключ, способы оплаты, настройки Checkout).",
  },
  amount_mismatch: {
    rule: broken,
    what: "Суммы заказа не сошлись при создании оплаты: ошибка в расчёте цен, скидок или доставки. Покупатели не могут заплатить.",
    todo: "Проверь последние изменения в src/domain/commerce (products.ts, catalog.ts, shipping.ts) и откати их, если нужно.",
  },
  internal_error: {
    rule: broken,
    what: "Оформление заказа упало с неожиданной ошибкой.",
    todo: "Найди в логах Vercel строку «Checkout failed unexpectedly»: там класс ошибки. На Hobby логи хранятся час.",
  },
  storage_error: {
    rule: outage,
    what: "База данных не отвечает: заказы не оформляются.",
    todo: "Проверь проект в Neon (статус, лимиты бесплатного тарифа) и DATABASE_URL в Vercel.",
  },
  stripe_unavailable: {
    rule: outage,
    what: "Stripe не отвечает или ограничил запросы: страница оплаты не открывается.",
    todo: "Проверь status.stripe.com. Если Stripe работает, посмотри в Workbench, не упираемся ли в лимит запросов.",
  },
  pickup_unavailable: {
    rule: outage,
    what: "InPost не отвечает на проверку пункта выдачи: заказы не оформляются.",
    todo: "Проверь, отвечает ли https://api-shipx-pl.easypack24.net/v1/points/ с номером пункта. Если InPost изменил API, правь src/server/integrations/inpost.ts.",
  },
} as const satisfies Record<
  string,
  { rule: AlertRule; what: string; todo: string }
>;

/** A checkout failure worth telling the developer about. */
export type CheckoutFailure = keyof typeof checkoutFailures;

/** Whether a checkout failure code is signalled; the shopper's own
 * mistakes (a wrong field, a sold-out item) are not. */
export function isReportedCheckoutFailure(
  failure: string,
): failure is CheckoutFailure {
  return Object.hasOwn(checkoutFailures, failure);
}

/** The signal text; no I/O. */
export function checkoutFailureAlert(
  failure: CheckoutFailure,
  at: Date = new Date(),
): string {
  const { rule, what, todo } = checkoutFailures[failure];
  return developerAlert({
    severity: "error",
    title: "Заказы не оформляются",
    fields: [
      ["Код", code(failure)],
      [
        "Сколько раз",
        escapeHtml(
          rule.repeats === 1
            ? "с первого раза"
            : `${rule.repeats} раза за ${rule.withinMs / MINUTE} минут`,
        ),
      ],
    ],
    what,
    todo,
    at,
  });
}

/** The parts of the hourly run (src/server/orders/scheduled-tasks.ts). */
export type ScheduledPart = "reconcile" | "deliver" | "forget";

const scheduledParts: Record<ScheduledPart, string> = {
  reconcile: "сверка оплат со Stripe",
  deliver: "отправка уведомлений",
  forget: "удаление старых контактов",
};

/** Each failed run is signalled, but not more often than this. */
const scheduledRule: AlertRule = {
  repeats: 1,
  withinMs: MINUTE,
  quietMs: 3 * 60 * MINUTE,
};

/** The signal text; no I/O. */
export function scheduledRunAlert(
  parts: ScheduledPart[],
  at: Date = new Date(),
): string {
  return developerAlert({
    severity: "error",
    title: "Ежечасный запуск с ошибкой",
    fields: [
      [
        "Не выполнено",
        escapeHtml(parts.map((part) => scheduledParts[part]).join(", ")),
      ],
    ],
    what: "Часть ежечасного запуска не выполнилась. Остальные части отработали, следующий запуск через час попробует снова.",
    todo: "Найди в логах Vercel строку «Scheduled task failed» с этой частью. Если сигнал повторяется, проверь базу (Neon) и Stripe.",
    at,
  });
}

/** What a report needs; tests pass fakes. */
export type ReportDeps = {
  gate: AlertGate;
  send: (text: string) => Promise<SendResult>;
  now: () => Date;
};

const sharedGate = new AlertGate();

export const reportDeps: ReportDeps = {
  gate: sharedGate,
  send: (text) => sendTelegramMessage(text, alertsChat()),
  now: () => new Date(),
};

/** Sends a signal if the gate lets it through; never throws. */
async function report(
  key: string,
  rule: AlertRule,
  text: (at: Date) => string,
  deps: ReportDeps,
): Promise<void> {
  const at = deps.now();
  if (!deps.gate.record(key, at.getTime(), rule)) return;
  try {
    const result = await deps.send(text(at));
    if (!result.ok) console.error("Failure alert not delivered", { key });
  } catch {
    // TELEGRAM_ALERT_CHAT_ID or the token is not set.
    console.error("Failure alert not sent", { key });
  }
}

/** Records a checkout failure and tells the developer when it is time. */
export function reportCheckoutFailure(
  failure: CheckoutFailure,
  deps: ReportDeps = reportDeps,
): Promise<void> {
  return report(
    `checkout:${failure}`,
    checkoutFailures[failure].rule,
    (at) => checkoutFailureAlert(failure, at),
    deps,
  );
}

/** Tells the developer which parts of the hourly run failed. */
export function reportScheduledFailure(
  parts: ScheduledPart[],
  deps: ReportDeps = reportDeps,
): Promise<void> {
  return report(
    "schedule",
    scheduledRule,
    (at) => scheduledRunAlert(parts, at),
    deps,
  );
}
