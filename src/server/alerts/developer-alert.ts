import {
  alertsChat,
  escapeHtml,
  sendTelegramMessage,
  type SendResult,
} from "../integrations/telegram";

// One look for every signal to the developer's chat: what broke, where
// (one bot serves dev and prod), when, the facts as labelled fields, then
// what happened and what to do in plain words. Telegram's HTML mode; the
// shopper's contacts and raw error messages never go in.

export type DeveloperAlert = {
  severity: "error" | "warning";
  title: string;
  /** Label and value; the value is already HTML (use code() for ids). */
  fields: [label: string, value: string][];
  /** What happened, in plain words. */
  what: string;
  /** The next step for the developer. */
  todo: string;
  at: Date;
};

/** An id or a code in a monospace span: easy to copy from the chat. */
export const code = (text: string): string =>
  `<code>${escapeHtml(text)}</code>`;

/** Where the signal comes from: the bot is the same on dev and prod. */
export function environmentLabel(
  env: Record<string, string | undefined> = process.env,
): string {
  switch (env.VERCEL_ENV) {
    case "production":
      return "🚀 prod · 1dnt.eu";
    case "preview":
      return `🧪 ${env.VERCEL_GIT_COMMIT_REF || "preview"}`;
    default:
      return "💻 локально";
  }
}

/** "9 дек., 19:22", Warsaw time: the shop's and the owner's clock. */
export function warsawTime(at: Date): string {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Warsaw",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);
}

/** The signal text; no I/O. */
export function developerAlert(
  alert: DeveloperAlert,
  env: Record<string, string | undefined> = process.env,
): string {
  const icon = alert.severity === "error" ? "🔴" : "🟠";
  return [
    `${icon} <b>${escapeHtml(alert.title)}</b>`,
    `<i>${escapeHtml(`${environmentLabel(env)} · ${warsawTime(alert.at)}`)}</i>`,
    "",
    ...alert.fields.map(([label, value]) => `${escapeHtml(label)}: ${value}`),
    "",
    "<b>Что случилось</b>",
    escapeHtml(alert.what),
    "",
    "<b>Что делать</b>",
    `<blockquote>${escapeHtml(alert.todo)}</blockquote>`,
  ].join("\n");
}

/** Sends a signal to the developer's chat (TELEGRAM_ALERT_CHAT_ID);
 * rejects when the chat or the bot token is not set. */
export async function sendToAlertsChat(text: string): Promise<SendResult> {
  return sendTelegramMessage(text, alertsChat());
}

/**
 * Sends a signal and never throws: whatever it is about has already
 * happened or been recorded, and a missing chat must not turn it into an
 * error. One that does not arrive is logged under `label` with `context`
 * (ids and codes only), never with the error, whose text could hold the
 * bot token. Resolves whether it arrived.
 */
export async function sendAlertSafely(
  text: string,
  label: string,
  context: Record<string, string>,
  send: (text: string) => Promise<SendResult> = sendToAlertsChat,
): Promise<boolean> {
  try {
    const result = await send(text);
    if (result.ok) return true;
    console.error(label, { ...context, reason: "not_delivered" });
  } catch {
    console.error(label, { ...context, reason: "not_sent" });
  }
  return false;
}
