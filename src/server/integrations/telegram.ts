import type { OrderSnapshot } from "../orders/order-snapshot";
import { SettingError } from "../setting-error";
import { languageName, zloty } from "./owner-format";

// Telegram messages to the owner about paid orders, sent and
// retried by the jobs worker. Two separate steps: the text is
// built from the stored order without I/O; sending is one HTTP call whose
// result says whether trying again can help. Contacts never go to Telegram:
// the message links to the private sheet instead.
// https://core.telegram.org/bots/api#sendmessage

/** A bot and the chat it writes to. */
export type TelegramChat = { token: string; chatId: string };

export type SendResult =
  | { ok: true; messageId: number }
  // Worth trying again later: the network, a timeout, Telegram's own
  // failure, or its rate limit (with the pause it asked for).
  | {
      ok: false;
      retry: true;
      reason: "network" | "timeout" | "server" | "rate_limited";
      retryAfterSeconds?: number;
    }
  // Telegram refused the request itself: a wrong token, a blocked bot, an
  // unknown chat, a broken text. Retrying sends the same refusal; a person
  // has to look.
  | { ok: false; retry: false; reason: "rejected"; status: number };

export const TELEGRAM_API = "https://api.telegram.org";
/** A Telegram answer usually takes well under a second. */
export const SEND_TIMEOUT_MS = 10_000;

function chatFrom(tokenName: string, chatName: string): TelegramChat {
  const token = process.env[tokenName];
  const chatId = process.env[chatName];
  if (!token) throw new SettingError(tokenName);
  if (!chatId) throw new SettingError(chatName);
  return { token, chatId };
}

/** The owner's chat (a test chat outside Production). */
export const ordersChat = (): TelegramChat =>
  chatFrom("TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID");

/** The developer's chat for failed jobs. */
export const alertsChat = (): TelegramChat =>
  chatFrom("TELEGRAM_BOT_TOKEN", "TELEGRAM_ALERT_CHAT_ID");

/** The private sheet with the contacts, linked from every message. */
export function ordersSheetUrl(): string {
  const url = process.env.ORDERS_SHEET_URL;
  if (!url) throw new SettingError("ORDERS_SHEET_URL");
  // The whole link from the browser: a bare spreadsheet id would make a
  // link Telegram cannot open.
  if (!url.startsWith("https://")) {
    throw new SettingError("ORDERS_SHEET_URL", "is not a valid URL");
  }
  return url;
}

/** Text for Telegram's HTML mode: <, > and & would be read as markup. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A message and, below it, an optional button that opens a link. */
export type TelegramMessage = {
  text: string;
  button?: { text: string; url: string };
};

/**
 * The message about a paid order, in Russian for the owner; no I/O. It names
 * the shopper's language, in which the owner writes to them; the contacts
 * stay in the private sheet: a button under the message opens it. A company
 * buyer is marked, but its NIP and name stay in the sheet too: a sole
 * trader's NIP is personal data.
 */
export function orderMessage(
  order: OrderSnapshot,
  sheetUrl: string,
): TelegramMessage {
  const invoiceLine = order.contact.company
    ? "\n🏢 Нужна фактура на фирму: NIP и название в таблице"
    : "";
  return {
    text: `🧾 <b>Новый заказ ${escapeHtml(order.orderId)}</b> — ${zloty(order.total)}
${order.items.map((item) => `• ${escapeHtml(item.title)} · ${escapeHtml(item.variant)} × ${item.qty}`).join("\n")}
📦 InPost ${escapeHtml(order.pickupPoint.id)}: ${escapeHtml(order.pickupPoint.address)}
🌐 Язык: ${escapeHtml(languageName(order.language))}${invoiceLine}`,
    button: { text: "Контакты покупателя в таблице заказов", url: sheetUrl },
  };
}

/** Sends one message; never throws, the result says whether to retry. */
export async function sendTelegramMessage(
  message: string | TelegramMessage,
  chat: TelegramChat,
  send: typeof fetch = fetch,
): Promise<SendResult> {
  const { text, button } =
    typeof message === "string"
      ? { text: message, button: undefined }
      : message;
  let response: Response;
  try {
    response = await send(`${TELEGRAM_API}/bot${chat.token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chat.chatId,
        text,
        parse_mode: "HTML",
        link_preview_options: { is_disabled: true },
        // A URL button: one tap opens the link, no tiny text to hit.
        ...(button && {
          reply_markup: { inline_keyboard: [[button]] },
        }),
      }),
      // Without a limit a stuck request would hold the job until Vercel
      // stops the function.
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
  } catch (error) {
    // The request never got an answer. The error text may hold the URL
    // with the token, so only the reason is logged.
    const reason =
      error instanceof DOMException && error.name === "TimeoutError"
        ? "timeout"
        : "network";
    console.error("Telegram request failed", { reason });
    return { ok: false, retry: true, reason };
  }

  // A gateway may answer with HTML: then there is no body to read.
  const body: unknown = await response.json().catch(() => null);
  const answer = (body ?? {}) as Record<string, unknown>;
  const result = (answer.result ?? {}) as Record<string, unknown>;
  if (
    response.ok &&
    answer.ok === true &&
    typeof result.message_id === "number"
  ) {
    return { ok: true, messageId: result.message_id };
  }

  // Status and Telegram's description only: never the text or the URL.
  console.error("Telegram did not deliver the message", {
    status: response.status,
    description:
      typeof answer.description === "string" ? answer.description : null,
  });

  if (response.status === 429) {
    const parameters = (answer.parameters ?? {}) as Record<string, unknown>;
    const retryAfter = parameters.retry_after;
    return {
      ok: false,
      retry: true,
      reason: "rate_limited",
      ...(typeof retryAfter === "number"
        ? { retryAfterSeconds: retryAfter }
        : {}),
    };
  }
  // Telegram's own failure, or a 2xx without a message id: try later.
  if (response.status >= 500 || response.ok) {
    return { ok: false, retry: true, reason: "server" };
  }
  // 400, 401, 403…: the same request gets the same refusal.
  return {
    ok: false,
    retry: false,
    reason: "rejected",
    status: response.status,
  };
}
