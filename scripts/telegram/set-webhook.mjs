// Points the bot at one environment: Telegram will post every message sent
// to the bot to <site>/api/telegram/webhook with TELEGRAM_WEBHOOK_SECRET.
// One bot has one webhook: dev until the release, then 1dnt.eu.
//
//   node --env-file=.env.local scripts/telegram/set-webhook.mjs https://dev.1dnt.eu
//   node --env-file=.env.local scripts/telegram/set-webhook.mjs https://1dnt.eu
//
// Needs TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET (the same value as in
// that environment on Vercel). A protected preview also needs
// VERCEL_AUTOMATION_BYPASS_SECRET, passed in the URL as for Stripe's webhook.
// Prints nothing secret: no token, no secret, no bypass value.

const site = process.argv[2];
const { TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET } = process.env;
if (!site || !TELEGRAM_BOT_TOKEN || !TELEGRAM_WEBHOOK_SECRET) {
  console.error(
    "Usage: node --env-file=.env.local scripts/telegram/set-webhook.mjs <site URL>\n" +
      "TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET must be set.",
  );
  process.exit(1);
}

const url = new URL("/api/telegram/webhook", site);
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
// Production is public; a preview is behind Vercel's protection.
if (bypass && url.hostname !== "1dnt.eu") {
  url.searchParams.set("x-vercel-protection-bypass", bypass);
}

const call = async (method, body) => {
  const response = await fetch(
    `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    },
  );
  return response.json();
};

const set = await call("setWebhook", {
  url: url.toString(),
  secret_token: TELEGRAM_WEBHOOK_SECRET,
  // Messages only: no edits, reactions or membership changes.
  allowed_updates: ["message"],
  // What piled up while the bot pointed elsewhere is not answered late.
  drop_pending_updates: true,
});
console.log("setWebhook:", set.ok ? "ok" : set.description);

const info = await call("getWebhookInfo");
const current = info.result?.url ? new URL(info.result.url) : null;
console.log(
  "now posting to:",
  current ? `${current.origin}${current.pathname}` : "nowhere",
);
if (info.result?.last_error_message) {
  console.log("last delivery error:", info.result.last_error_message);
}
