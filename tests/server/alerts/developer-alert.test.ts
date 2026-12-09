import assert from "node:assert/strict";
import { test } from "node:test";
import {
  code,
  developerAlert,
  environmentLabel,
  warsawTime,
} from "../../../src/server/alerts/developer-alert";
import {
  describeJobFailure,
  failedJobAlert,
} from "../../../src/server/orders/deliver-notifications";
import { paymentRejectedAlert } from "../../../src/server/orders/payment-alerts";

// 18:22 UTC is 19:22 in Warsaw in December.
const at = new Date("2026-12-09T18:22:00Z");

test("the signal says where it comes from: dev, prod or a local run", () => {
  assert.equal(
    environmentLabel({ VERCEL_ENV: "production" }),
    "🚀 prod · 1dnt.eu",
  );
  assert.equal(
    environmentLabel({ VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "dev" }),
    "🧪 dev",
  );
  assert.equal(environmentLabel({}), "💻 локально");
});

test("the time is Warsaw time", () => {
  assert.match(warsawTime(at), /19:22/);
});

test("a signal has a title, the place and time, fields and two sections", () => {
  const text = developerAlert(
    {
      severity: "error",
      title: "Задача не выполнена",
      fields: [["Заказ", code("ord_1")]],
      what: "Книга не отвечала.",
      todo: "Допиши строку.",
      at,
    },
    { VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "dev" },
  );
  const lines = text.split("\n");
  assert.equal(lines[0], "🔴 <b>Задача не выполнена</b>");
  assert.match(lines[1], /^<i>🧪 dev · .*19:22<\/i>$/);
  assert.ok(text.includes("Заказ: <code>ord_1</code>"), text);
  assert.ok(text.includes("<b>Что случилось</b>\nКнига не отвечала."), text);
  assert.ok(
    text.includes("<b>Что делать</b>\n<blockquote>Допиши строку.</blockquote>"),
    text,
  );
});

test("data in a signal is escaped for Telegram's HTML mode", () => {
  const text = paymentRejectedAlert(
    "ord_<b>&",
    "amount_mismatch",
    "webhook",
    at,
  );
  assert.ok(text.includes("<code>ord_&lt;b&gt;&amp;</code>"), text);
});

test("every failure code tells what happened and what to do", () => {
  for (const error of [
    "config:ORDERS_SHEET_URL",
    "telegram:rejected:403",
    "telegram:rejected:400",
    "telegram:timeout",
    "sheets:storage_error",
    "order_not_found",
    "exception",
    "exception:TypeError",
  ]) {
    const { what, todo } = describeJobFailure(error);
    assert.ok(what.length > 10 && todo.length > 10, error);
  }
  assert.match(
    describeJobFailure("config:ORDERS_SHEET_URL").todo,
    /ORDERS_SHEET_URL/,
  );
  assert.match(
    describeJobFailure("telegram:rejected:403").what,
    /заблокирован/,
  );
  assert.match(describeJobFailure("exception:TypeError").what, /TypeError/);
});

test("a failed job's signal names the order, the task and the attempts", () => {
  const job = {
    jobId: "7",
    orderId: "ord_1",
    taskType: "sheets_sync" as const,
    attempts: 10,
    generation: 1,
  };
  const text = failedJobAlert(job, "sheets:storage_error", at);
  assert.ok(text.includes("<code>ord_1</code>"), text);
  assert.ok(text.includes("строка в книге заказов"), text);
  assert.ok(text.includes("Попытки: 10 из 10"), text);
  assert.ok(text.includes("<code>sheets:storage_error</code>"), text);
  const early = failedJobAlert(
    { ...job, taskType: "telegram", attempts: 1 },
    "telegram:rejected:403",
    at,
  );
  assert.ok(early.includes("1 из 10, повтор не поможет"), early);
});
