import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  SEND_TIMEOUT_MS,
  TELEGRAM_API,
  escapeHtml,
  ordersChat,
  ordersSheetUrl,
  orderMessage,
  sendTelegramMessage,
} from "../../../src/server/integrations/telegram";
import { zloty } from "../../../src/server/integrations/owner-format";
import type { OrderSnapshot } from "../../../src/server/orders/order-snapshot";

const sheet = "https://docs.google.com/spreadsheets/d/abc/edit?gid=1&x=2";
const chat = { token: "123456:SECRET-TOKEN", chatId: "-1001" };

const order = (overrides: Partial<OrderSnapshot> = {}) =>
  ({
    orderId: "ord_demo_001",
    total: 28_299,
    language: "pl",
    items: [
      {
        title: "Ошейник Base BioThane®",
        variant: "Military Olive · S",
        qty: 1,
      },
      {
        title: "Поводок Base BioThane®",
        variant: "Onyx Black · 1,5 м",
        qty: 2,
      },
    ],
    pickupPoint: {
      id: "WAW-DEMO",
      country: "PL",
      type: "parcel_locker",
      address: "Adres testowy 1, 00-001 Warszawa",
    },
    contact: {
      firstName: "Anna",
      lastName: "Nowak",
      email: "anna@example.com",
      phone: "+48512345678",
    },
    ...overrides,
  }) as unknown as OrderSnapshot;

// --- Text -------------------------------------------------------------------

test("money reads the Polish way", () => {
  assert.equal(zloty(28_299), "282,99 zł");
  assert.equal(zloty(26_600), "266,00 zł");
});

test("the message names the order, the total, every line and the point", () => {
  const { text } = orderMessage(order(), sheet);
  assert.ok(text.includes("ord_demo_001"), text);
  assert.ok(text.includes("282,99 zł"), text);
  assert.ok(
    text.includes("Ошейник Base BioThane® · Military Olive · S × 1"),
    text,
  );
  assert.ok(text.includes("Поводок Base BioThane® · Onyx Black · 1,5 м × 2"));
  assert.ok(text.includes("WAW-DEMO") && text.includes("Adres testowy 1"));
});

test("the message names the shopper's language, in which to reply", () => {
  const { text } = orderMessage(order(), sheet);
  assert.ok(text.endsWith("\n🌐 Язык: Польский"), text);
  assert.ok(
    orderMessage(order({ language: "uk" }), sheet).text.endsWith(
      "Язык: Украинский",
    ),
  );
  // A code without a name shows as it is, still escaped.
  assert.ok(
    orderMessage(order({ language: "<de>" }), sheet).text.endsWith(
      "Язык: &lt;de&gt;",
    ),
  );
});

test("a button opens the sheet; the message carries no contacts", () => {
  const { text, button } = orderMessage(order(), sheet);
  assert.deepEqual(button, {
    text: "Контакты покупателя в таблице заказов",
    url: sheet,
  });
  assert.ok(!text.includes("href="), text);
  for (const secret of ["Anna", "Nowak", "anna@example.com", "+48512345678"]) {
    assert.ok(!text.includes(secret), secret);
  }
});

test("<, > and & are escaped for Telegram's HTML mode; _ stays as is", () => {
  assert.equal(
    escapeHtml(`a < b & c > d "e" f_g`),
    "a &lt; b &amp; c &gt; d &quot;e&quot; f_g",
  );
  const { text } = orderMessage(
    order({
      orderId: "ord_a_b",
      items: [{ title: "Smycz <XL> & co", variant: "Black_1", qty: 1 }],
      pickupPoint: { id: "KRA_01", address: "ul. A&B <2>" },
    } as unknown as Partial<OrderSnapshot>),
    sheet,
  );
  assert.ok(text.includes("Smycz &lt;XL&gt; &amp; co · Black_1 × 1"), text);
  assert.ok(text.includes("ul. A&amp;B &lt;2&gt;"), text);
  assert.ok(text.includes("ord_a_b"), text);
  // No raw markup is left from the data: only our own tags.
  const tags = text.match(/<\/?[a-z]+[^>]*>/g) ?? [];
  assert.ok(
    tags.every((tag) => /^<\/?b>/.test(tag)),
    tags.join(" "),
  );
});

// --- Sending ------------------------------------------------------------------

function fakeFetch(t: TestContext, reply: () => Promise<Response> | Response) {
  return t.mock.fn<typeof fetch>(async () => reply());
}

const quiet = (t: TestContext) => t.mock.method(console, "error", () => {});

test("a delivered message returns Telegram's message id", async (t) => {
  const send = fakeFetch(t, () =>
    Response.json({ ok: true, result: { message_id: 42 } }),
  );
  assert.deepEqual(await sendTelegramMessage("hi", chat, send), {
    ok: true,
    messageId: 42,
  });
});

test("the request: one POST with the chat, HTML mode and a timeout", async (t) => {
  const send = fakeFetch(t, () =>
    Response.json({ ok: true, result: { message_id: 1 } }),
  );
  await sendTelegramMessage("<b>hi</b>", chat, send);
  assert.equal(send.mock.callCount(), 1);
  const [url, init] = send.mock.calls[0].arguments as [string, RequestInit];
  assert.equal(url, `${TELEGRAM_API}/bot${chat.token}/sendMessage`);
  assert.equal(init.method, "POST");
  const body = JSON.parse(String(init.body));
  assert.equal(body.chat_id, "-1001");
  assert.equal(body.text, "<b>hi</b>");
  assert.equal(body.parse_mode, "HTML");
  assert.ok(init.signal instanceof AbortSignal);
  assert.ok(SEND_TIMEOUT_MS <= 15_000);
});

test("a button goes under the message as one URL button", async (t) => {
  const send = fakeFetch(t, () =>
    Response.json({ ok: true, result: { message_id: 1 } }),
  );
  await sendTelegramMessage(
    { text: "hi", button: { text: "Open", url: sheet } },
    chat,
    send,
  );
  const [, init] = send.mock.calls[0].arguments as [string, RequestInit];
  const body = JSON.parse(String(init.body));
  assert.equal(body.text, "hi");
  assert.deepEqual(body.reply_markup, {
    inline_keyboard: [[{ text: "Open", url: sheet }]],
  });
});

test("a plain text message has no buttons", async (t) => {
  const send = fakeFetch(t, () =>
    Response.json({ ok: true, result: { message_id: 1 } }),
  );
  await sendTelegramMessage("hi", chat, send);
  const [, init] = send.mock.calls[0].arguments as [string, RequestInit];
  assert.equal("reply_markup" in JSON.parse(String(init.body)), false);
});

test("ok: false is never a delivery", async (t) => {
  quiet(t);
  for (const reply of [
    () => Response.json({ ok: false, error_code: 400 }, { status: 200 }),
    () => Response.json({ ok: true, result: {} }),
    () => new Response("<html>gateway</html>", { status: 200 }),
  ]) {
    const result = await sendTelegramMessage("hi", chat, fakeFetch(t, reply));
    assert.equal(result.ok, false);
  }
});

test("Telegram's refusals are not retried", async (t) => {
  quiet(t);
  for (const [status, description] of [
    [400, "Bad Request: chat not found"],
    [401, "Unauthorized"],
    [403, "Forbidden: bot was blocked by the user"],
  ] as const) {
    const result = await sendTelegramMessage(
      "hi",
      chat,
      fakeFetch(t, () =>
        Response.json(
          { ok: false, error_code: status, description },
          { status },
        ),
      ),
    );
    assert.deepEqual(result, {
      ok: false,
      retry: false,
      reason: "rejected",
      status,
    });
  }
});

test("the rate limit is retried after the pause Telegram asked for", async (t) => {
  quiet(t);
  const result = await sendTelegramMessage(
    "hi",
    chat,
    fakeFetch(t, () =>
      Response.json(
        {
          ok: false,
          error_code: 429,
          description: "Too Many Requests: retry after 7",
          parameters: { retry_after: 7 },
        },
        { status: 429 },
      ),
    ),
  );
  assert.deepEqual(result, {
    ok: false,
    retry: true,
    reason: "rate_limited",
    retryAfterSeconds: 7,
  });
});

test("Telegram's own failures are retried", async (t) => {
  quiet(t);
  for (const reply of [
    () => Response.json({ ok: false, error_code: 500 }, { status: 500 }),
    () => new Response("Bad gateway", { status: 502 }),
  ]) {
    assert.deepEqual(
      await sendTelegramMessage("hi", chat, fakeFetch(t, reply)),
      { ok: false, retry: true, reason: "server" },
    );
  }
});

test("a network error or a timeout is retried, never thrown", async (t) => {
  quiet(t);
  const network = await sendTelegramMessage(
    "hi",
    chat,
    fakeFetch(t, () => {
      throw new TypeError("fetch failed");
    }),
  );
  assert.deepEqual(network, { ok: false, retry: true, reason: "network" });
  const timeout = await sendTelegramMessage(
    "hi",
    chat,
    fakeFetch(t, () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    }),
  );
  assert.deepEqual(timeout, { ok: false, retry: true, reason: "timeout" });
});

test("logs never carry the token or the message text", async (t) => {
  const errors = quiet(t);
  const { text } = orderMessage(order(), sheet);
  for (const reply of [
    () =>
      Response.json(
        { ok: false, description: "chat not found" },
        { status: 400 },
      ),
    () => {
      throw new TypeError(`fetch failed for ${TELEGRAM_API}/bot${chat.token}`);
    },
  ]) {
    await sendTelegramMessage(text, chat, fakeFetch(t, reply));
  }
  const logged = JSON.stringify(
    errors.mock.calls.map((call) => call.arguments),
  );
  assert.ok(!logged.includes(chat.token), logged);
  assert.ok(!logged.includes("ord_demo_001"), logged);
  assert.ok(!logged.includes("Ошейник"), logged);
});

// --- Settings ---------------------------------------------------------------

test("a missing or unusable setting is named, without its value", (t) => {
  const saved = { ...process.env };
  t.after(() => {
    for (const key of [
      "ORDERS_SHEET_URL",
      "TELEGRAM_BOT_TOKEN",
      "TELEGRAM_CHAT_ID",
    ]) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  delete process.env.ORDERS_SHEET_URL;
  assert.throws(ordersSheetUrl, { setting: "ORDERS_SHEET_URL" });
  // A bare spreadsheet id is not a link Telegram can open.
  process.env.ORDERS_SHEET_URL = "1QAAkHVwFqGNwCmgH5LQ_I7TtIPy1ejIp963jHWl-qPY";
  assert.throws(ordersSheetUrl, {
    setting: "ORDERS_SHEET_URL",
    message: "ORDERS_SHEET_URL is not a valid URL",
  });
  process.env.ORDERS_SHEET_URL = sheet;
  assert.equal(ordersSheetUrl(), sheet);

  process.env.TELEGRAM_BOT_TOKEN = chat.token;
  delete process.env.TELEGRAM_CHAT_ID;
  assert.throws(ordersChat, {
    setting: "TELEGRAM_CHAT_ID",
    message: "TELEGRAM_CHAT_ID is not set",
  });
  delete process.env.TELEGRAM_BOT_TOKEN;
  assert.throws(ordersChat, { setting: "TELEGRAM_BOT_TOKEN" });
});

test("a company buyer is marked, its NIP and name stay in the sheet", () => {
  const plain = orderMessage(order(), sheet).text;
  assert.ok(!plain.includes("фактура"), plain);

  const { text } = orderMessage(
    order({
      contact: {
        firstName: "Anna",
        lastName: "Nowak",
        email: "anna@example.com",
        phone: "+48512345678",
        company: {
          nip: "1234563218",
          name: "Psia Szkoła Anna Nowak",
          street: "ul. Leśna 12/4",
          postalCity: "05-500 Piaseczno",
        },
      },
    }),
    sheet,
  );
  assert.ok(
    text.endsWith("🏢 Нужна фактура на фирму: NIP и название в таблице"),
  );
  for (const secret of ["1234563218", "Psia", "Leśna", "Piaseczno"]) {
    assert.ok(!text.includes(secret), secret);
  }
});
