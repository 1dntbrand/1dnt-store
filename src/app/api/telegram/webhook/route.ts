import {
  botReply,
  isTelegramWebhook,
} from "@/server/integrations/telegram-bot";

// Telegram posts every message sent to the bot here (setWebhook with
// TELEGRAM_WEBHOOK_SECRET). The reply rides in the response itself, a Bot
// API call Telegram makes on our behalf, so the route needs no token and
// makes no request of its own.
// https://core.telegram.org/bots/faq#how-can-i-make-requests-in-response-to-updates
export async function POST(request: Request) {
  if (
    !isTelegramWebhook(
      request.headers.get("x-telegram-bot-api-secret-token"),
      process.env.TELEGRAM_WEBHOOK_SECRET,
    )
  ) {
    return Response.json({ ok: false }, { status: 401 });
  }

  // Anything unreadable is acknowledged: Telegram would only resend it.
  const update: unknown = await request.json().catch(() => null);
  const reply = botReply(update);
  if (!reply) return Response.json({ ok: true });

  return Response.json({
    method: "sendMessage",
    chat_id: reply.chatId,
    text: reply.text,
    parse_mode: "HTML",
  });
}
