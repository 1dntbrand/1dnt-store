import { createHash, timingSafeEqual } from "node:crypto";
import { escapeHtml } from "./telegram";

// What the bot says when someone writes to it. The bot is a notifier: in
// its private chat it answers every message with what it is and the chat's
// number (that number goes into TELEGRAM_CHAT_ID or TELEGRAM_ALERT_CHAT_ID);
// in a group, such as the owner's, it stays silent except for /chatid, so the
// group only ever sees orders and alerts. Telegram posts each message to
// /api/telegram/webhook (scripts/telegram/set-webhook.mjs points the bot
// there). One bot has one webhook: dev until the release, then 1dnt.eu.
// https://core.telegram.org/bots/api#setwebhook

/**
 * Whether a request comes from Telegram: setWebhook was given
 * TELEGRAM_WEBHOOK_SECRET, and Telegram sends it back in the
 * X-Telegram-Bot-Api-Secret-Token header. No secret lets nobody in.
 */
export function isTelegramWebhook(
  header: string | null,
  secret: string | undefined,
): boolean {
  if (!secret || header === null) return false;
  // Equal-length digests for timingSafeEqual, without revealing the
  // secret's length (as for CRON_SECRET).
  const given = createHash("sha256").update(header).digest();
  const expected = createHash("sha256").update(secret).digest();
  return timingSafeEqual(given, expected);
}

/** A reply to send to the chat the message came from. */
export type BotReply = { chatId: string; text: string };

export const PRIVATE_REPLY =
  "Это служебный бот магазина 1DNT. Он присылает уведомления о заказах и сбоях, отвечать ему не нужно.";

/**
 * The bot's answer to one update, or null for silence: a message in its
 * private chat gets the introduction and the chat's number; in a group
 * only /chatid (also /chatid@bot) gets the group's number. Edits, messages
 * from other bots and anything else Telegram sends are ignored.
 */
export function botReply(update: unknown): BotReply | null {
  const message = (update as { message?: unknown } | null)?.message;
  if (typeof message !== "object" || message === null) return null;
  const { chat, from, text } = message as {
    chat?: { id?: unknown; type?: unknown };
    from?: { is_bot?: unknown };
    text?: unknown;
  };
  if (typeof chat?.id !== "number" || from?.is_bot === true) return null;

  const chatId = String(chat.id);
  const number = `Номер этого чата: <code>${escapeHtml(chatId)}</code>`;

  if (chat.type === "private") {
    return { chatId, text: `${PRIVATE_REPLY}\n\n${number}` };
  }

  const command = typeof text === "string" ? text.trim().split(/\s/)[0] : "";
  if (
    (chat.type === "group" || chat.type === "supergroup") &&
    /^\/chatid(@\w+)?$/i.test(command)
  ) {
    return { chatId, text: number };
  }
  return null;
}
