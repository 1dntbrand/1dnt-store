import {
  alertsChat,
  escapeHtml,
  sendTelegramMessage,
  type SendResult,
} from "../integrations/telegram";
import type { ApplyResult } from "./confirm-payment";

// A payment Stripe reports as made that our store refused to confirm: the
// money may be taken while the order stays unpaid. Nobody would notice in
// the logs, so the developer's chat gets a signal with the order id and the
// reason, never the shopper's contacts.

export type PaymentRejection = Extract<ApplyResult, { ok: false }>["code"];

/** Where the refused confirmation came from. */
export type ConfirmationSource = "webhook" | "return" | "reconcile";

const reasons: Record<PaymentRejection, string> = {
  amount_mismatch: "сумма оплаты не совпала с суммой заказа",
  currency_mismatch: "валюта оплаты не PLN",
  session_mismatch: "оплачена не та сессия Stripe, что записана у заказа",
  unexpected_state: "оплата пришла для заказа, который уже закрыт",
  order_not_found: "заказа с таким номером нет в базе",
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
  code: PaymentRejection,
  source: ConfirmationSource,
): string {
  return [
    `🚨 <b>Оплата требует проверки: заказ ${escapeHtml(orderId)}</b>`,
    `Причина: ${reasons[code]} (${code}).`,
    `Откуда: ${sources[source]}.`,
    "Деньги могли быть списаны, а заказ не подтверждён. Найди платёж в Stripe по номеру заказа.",
  ].join("\n");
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
