import {
  alertsChat,
  escapeHtml,
  sendTelegramMessage,
  type SendResult,
} from "../integrations/telegram";
import { code, developerAlert } from "../alerts/developer-alert";
import type { ApplyResult } from "./confirm-payment";

// A payment Stripe reports as made that our store refused to confirm: the
// money may be taken while the order stays unpaid. Nobody would notice in
// the logs, so the developer's chat gets a signal with the order id and the
// reason, never the shopper's contacts.

export type PaymentRejection = Extract<ApplyResult, { ok: false }>["code"];

/** Where the refused confirmation came from. */
export type ConfirmationSource = "webhook" | "return" | "reconcile";

const reasons: Record<PaymentRejection, { what: string; todo: string }> = {
  amount_mismatch: {
    what: "Сумма оплаты не совпала с суммой заказа. Деньги могли быть списаны, а заказ не подтверждён.",
    todo: "Найди платёж в Stripe по номеру заказа и сверь сумму. Если списано не то, верни платёж и напиши покупателю.",
  },
  currency_mismatch: {
    what: "Оплата пришла не в PLN. Так быть не должно: сессии создаются только в злотых.",
    todo: "Найди сессию в Stripe по номеру заказа, верни платёж и разберись, откуда другая валюта.",
  },
  session_mismatch: {
    what: "Оплачена не та сессия Stripe, что записана у заказа: скорее всего, покупатель оплатил старую вкладку.",
    todo: "Проверь в Stripe, нет ли двойной оплаты по этому заказу, и верни лишний платёж.",
  },
  unexpected_state: {
    what: "Деньги пришли за заказ, который уже закрыт (истёк или отклонён).",
    todo: "Найди платёж в Stripe: верни его или оформи заказ вручную и напиши покупателю.",
  },
  order_not_found: {
    what: "Пришла оплата, а заказа с таким номером в базе нет.",
    todo: "Найди платёж в Stripe и разберись: чужой платёж, удалённый заказ или другая база.",
  },
};

const sources: Record<ConfirmationSource, string> = {
  webhook: "webhook Stripe",
  return: "возврат покупателя на страницу результата",
  reconcile: "сверка по расписанию",
};

/**
 * Whether this source reports this refusal. Most refusals are stored with
 * the event id, and a repeat of the same event is a duplicate, so each
 * source reports them once. A currency or unknown-order refusal is not
 * stored: only the webhook reports it, because Stripe does not send an
 * acknowledged event again, while the result page and the schedule would
 * repeat it on every visit and every run.
 */
export function reportsRejection(
  code: PaymentRejection,
  source: ConfirmationSource,
): boolean {
  if (source === "webhook") return true;
  return code !== "currency_mismatch" && code !== "order_not_found";
}

/** The signal text; no I/O. */
export function paymentRejectedAlert(
  orderId: string,
  rejection: PaymentRejection,
  source: ConfirmationSource,
  at: Date = new Date(),
): string {
  return developerAlert({
    severity: "error",
    title: "Оплата требует проверки",
    fields: [
      ["Заказ", code(orderId)],
      ["Откуда", escapeHtml(sources[source])],
      ["Код", code(rejection)],
    ],
    ...reasons[rejection],
    at,
  });
}

/** Sends the signal; never throws, a failed signal is only logged. */
export async function alertPaymentRejected(
  orderId: string,
  code: PaymentRejection,
  source: ConfirmationSource,
  send: (text: string) => Promise<SendResult> = (text) =>
    sendTelegramMessage(text, alertsChat()),
): Promise<void> {
  try {
    const result = await send(paymentRejectedAlert(orderId, code, source));
    if (!result.ok) {
      console.error("Payment alert not delivered", { orderId, code });
    }
  } catch {
    // TELEGRAM_ALERT_CHAT_ID or the token is not set.
    console.error("Payment alert not sent", { orderId, code });
  }
}
