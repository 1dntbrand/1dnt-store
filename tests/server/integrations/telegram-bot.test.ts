import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PRIVATE_REPLY,
  botReply,
  isTelegramWebhook,
} from "../../../src/server/integrations/telegram-bot";

const message = (chat: object, extra: object = {}) => ({
  update_id: 1,
  message: {
    message_id: 7,
    from: { id: 42, is_bot: false },
    chat,
    text: "/start",
    ...extra,
  },
});

// --- Who may post updates ---------------------------------------------------

test("only Telegram's exact secret is let in", () => {
  assert.equal(isTelegramWebhook("s3cret-token", "s3cret-token"), true);
  assert.equal(isTelegramWebhook("s3cret-tokeN", "s3cret-token"), false);
  assert.equal(isTelegramWebhook("s3cret", "s3cret-token"), false);
  assert.equal(isTelegramWebhook(null, "s3cret-token"), false);
});

test("without a configured secret nobody is let in", () => {
  assert.equal(isTelegramWebhook("", undefined), false);
  assert.equal(isTelegramWebhook("", ""), false);
  assert.equal(isTelegramWebhook("anything", undefined), false);
});

// --- What the bot answers ---------------------------------------------------

test("in its private chat the bot says what it is and the chat's number", () => {
  assert.deepEqual(botReply(message({ id: 123456789, type: "private" })), {
    chatId: "123456789",
    text: `${PRIVATE_REPLY}\n\nНомер этого чата: <code>123456789</code>`,
  });
});

test("any private message gets the same answer, not only /start", () => {
  const reply = botReply(
    message({ id: 5, type: "private" }, { text: "привет" }),
  );
  assert.equal(reply?.chatId, "5");
  assert.ok(reply?.text.startsWith(PRIVATE_REPLY));
  // A photo or a sticker has no text and is answered too.
  assert.ok(botReply(message({ id: 5, type: "private" }, { text: undefined })));
});

test("in a group the bot stays silent", () => {
  for (const text of ["/start", "привет", "chatid", "/chat_id"]) {
    assert.equal(
      botReply(message({ id: -1001234, type: "supergroup" }, { text })),
      null,
      text,
    );
  }
});

test("in a group /chatid tells the group's number", () => {
  for (const text of ["/chatid", "/chatid@onednt_store_bot", " /CHATID "]) {
    assert.deepEqual(
      botReply(message({ id: -1001234, type: "supergroup" }, { text })),
      { chatId: "-1001234", text: "Номер этого чата: <code>-1001234</code>" },
      text,
    );
  }
  assert.equal(
    botReply(message({ id: -55, type: "group" }, { text: "/chatid" }))?.chatId,
    "-55",
  );
});

test("channels, other bots and other updates get no answer", () => {
  assert.equal(
    botReply(message({ id: -100, type: "channel" }, { text: "/chatid" })),
    null,
  );
  assert.equal(
    botReply(
      message({ id: 9, type: "private" }, { from: { id: 9, is_bot: true } }),
    ),
    null,
  );
  assert.equal(botReply({ update_id: 2, edited_message: {} }), null);
  assert.equal(botReply({ update_id: 3, message: { text: "no chat" } }), null);
  assert.equal(botReply(null), null);
  assert.equal(botReply("nonsense"), null);
});
