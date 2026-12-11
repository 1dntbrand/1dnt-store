import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";

const secret = "orders-apps-script-test-secret";
const source = readFileSync(
  new URL("../../../scripts/google-orders/Code.gs", import.meta.url),
  "utf8",
);

const header = [
  "№ заказа",
  "Дата оплаты",
  "Что изготовить",
  "Покупатель",
  "Телефон",
  "Эл. почта",
  "Язык",
  "Пункт InPost",
  "Оплата",
  "Статус заказа",
  "Трек-номер",
];

const order = {
  orderId: "ord_demo_001",
  paidAt: "2026-11-18T12:00:00.000Z",
  itemsLabel:
    "Base · ошейник · чёрный · S × 1\nBase · поводок · чёрный · 1,5 м × 1",
  customerName: "Anna Nowak",
  phone: "+48 500 000 000",
  email: "anna@example.com",
  languageLabel: "Польский",
  pickupPointLabel: "WAW-DEMO · Adres testowy",
  paymentLabel: "Оплачено · 282,99 zł",
};

type Cell = string | number;
type CellData = {
  userEnteredValue: { stringValue?: string; numberValue?: number };
  userEnteredFormat?: { numberFormat?: { type: string; pattern: string } };
};
type Request = {
  appendDimension?: { sheetId: number; dimension: string; length: number };
  updateCells?: {
    start: { sheetId: number; rowIndex: number; columnIndex: number };
    rows: { values: CellData[] }[];
  };
};

// An in-memory «Заказы» sheet that really applies batchUpdate requests.
function createOrdersBook({
  rows = [header] as Cell[][],
  maxRows = 1000,
  busy = false,
} = {}) {
  const state = { rows: rows.map((row) => [...row]), maxRows };
  const batches: Request[][] = [];

  const sheet = {
    getSheetId: () => 0,
    getParent: () => ({
      getId: () => "test-book-id",
      getSpreadsheetTimeZone: () => "Europe/Warsaw",
    }),
    getLastRow: () => state.rows.length,
    getMaxRows: () => state.maxRows,
    getRange(row: number, column: number, height: number, width: number) {
      assert.deepEqual([row, column, width], [2, 1, 1]);
      return {
        getValues: () =>
          state.rows.slice(1, 1 + height).map((cells) => [cells[0] ?? ""]),
      };
    },
  };

  const book = createContext({
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key: string) =>
          key === "GOOGLE_SHEETS_SIGNING_SECRET" ? secret : null,
      }),
    },
    Utilities: {
      Charset: { UTF_8: "utf8" },
      computeHmacSha256Signature: (value: string, key: string) =>
        createHmac("sha256", key).update(value, "utf8").digest(),
      base64Encode: (bytes: Buffer) => bytes.toString("base64"),
      formatDate: (date: Date) => date.toISOString().slice(0, -1),
    },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (body: string) => ({ setMimeType: () => body }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => !busy,
        releaseLock: () => {},
      }),
    },
    Sheets: {
      Spreadsheets: {
        batchUpdate({ requests }: { requests: Request[] }, id: string) {
          assert.equal(id, "test-book-id");
          batches.push(structuredClone(requests));
          for (const request of requests) {
            if (request.appendDimension) {
              state.maxRows += request.appendDimension.length;
              continue;
            }
            const { start, rows } = request.updateCells!;
            if (start.rowIndex >= state.maxRows) {
              throw new Error("exceeds grid limits");
            }
            while (state.rows.length <= start.rowIndex) state.rows.push([]);
            rows[0].values.forEach((cell, offset) => {
              const { stringValue, numberValue } = cell.userEnteredValue;
              state.rows[start.rowIndex][start.columnIndex + offset] =
                stringValue ?? (numberValue as number);
            });
          }
        },
      },
    },
  });
  runInContext(source, book);
  book.getOrdersSheet = () => sheet;

  const submit = (payload: unknown, action = "order.upsert") => {
    const issuedAt = Date.now();
    const body = JSON.stringify({ action, payload });
    const signature = createHmac("sha256", secret)
      .update(`${issuedAt}.${body}`, "utf8")
      .digest("base64");
    const contents = JSON.stringify({ issuedAt, body, signature });
    return JSON.parse(book.doPost({ postData: { contents } }));
  };

  return { state, batches, submit };
}

test("creates a row with the site columns, a payment date and the status «Новый»", () => {
  const book = createOrdersBook();

  assert.deepEqual(book.submit(order), { ok: true, status: "created" });

  const row = book.state.rows[1];
  assert.equal(row[0], order.orderId);
  assert.equal(typeof row[1], "number");
  assert.deepEqual(row.slice(2, 9), [
    order.itemsLabel,
    order.customerName,
    order.phone,
    order.email,
    order.languageLabel,
    order.pickupPointLabel,
    order.paymentLabel,
  ]);
  assert.equal(row[9], "Новый");
  assert.equal(row[10], undefined);
});

// The site sends the sums too (L «Сумма», M «Возвращено»), in grosze.
const withSums = { ...order, amountTotal: 28_299, amountRefunded: 0 };

test("writes the total and the refunded part as money numbers in L and M", () => {
  const book = createOrdersBook();

  assert.deepEqual(book.submit(withSums), { ok: true, status: "created" });
  assert.deepEqual(book.state.rows[1].slice(11, 13), [282.99, 0]);
  const sums = book.batches[0].find(
    (request) => request.updateCells?.start.columnIndex === 11,
  );
  for (const cell of sums!.updateCells!.rows[0].values) {
    assert.deepEqual(cell.userEnteredFormat?.numberFormat, {
      type: "NUMBER",
      pattern: '#,##0.00" zł";-#,##0.00" zł";""',
    });
  }
});

test("a refund updates the sums and keeps the owner's columns", () => {
  const book = createOrdersBook();
  book.submit(withSums);
  book.state.rows[1][9] = "Отправлен";
  book.state.rows[1][10] = "TRACK-123";

  book.submit({
    ...withSums,
    paymentLabel: "Частичный возврат · возвращено 50,00 zł",
    amountRefunded: 5000,
  });

  assert.deepEqual(book.state.rows[1].slice(9, 13), [
    "Отправлен",
    "TRACK-123",
    282.99,
    50,
  ]);
});

test("a payload without sums, from an older site, leaves L and M alone", () => {
  const book = createOrdersBook();
  book.submit(withSums);

  assert.deepEqual(book.submit(order), { ok: true, status: "updated" });
  assert.deepEqual(book.state.rows[1].slice(11, 13), [282.99, 0]);
  assert.ok(
    book.batches[1].every(
      (request) => (request.updateCells?.start.columnIndex ?? 0) < 9,
    ),
  );
});

test("updates the same row and keeps the owner's status and tracking number", () => {
  const book = createOrdersBook();
  book.submit(order);
  book.state.rows[1][9] = "Отправлен";
  book.state.rows[1][10] = "TRACK-123";

  const refunded = {
    ...order,
    paymentLabel: "Частичный возврат · возвращено 50,00 zł",
  };
  assert.deepEqual(book.submit(refunded), { ok: true, status: "updated" });

  assert.equal(book.state.rows.length, 2);
  assert.equal(book.state.rows[1][8], refunded.paymentLabel);
  assert.equal(book.state.rows[1][9], "Отправлен");
  assert.equal(book.state.rows[1][10], "TRACK-123");
});

test("a repeated identical call changes nothing but reports an update", () => {
  const book = createOrdersBook();
  book.submit(order);
  const before = structuredClone(book.state.rows);

  assert.deepEqual(book.submit(order), { ok: true, status: "updated" });
  assert.deepEqual(book.state.rows, before);
});

test("matches the whole order number: ord_1 does not find ord_10", () => {
  const book = createOrdersBook();
  book.submit({ ...order, orderId: "ord_10" });

  assert.deepEqual(book.submit({ ...order, orderId: "ord_1" }), {
    ok: true,
    status: "created",
  });
  assert.deepEqual(
    book.state.rows.slice(1).map((row) => row[0]),
    ["ord_10", "ord_1"],
  );
});

test("writes formula-like customer text literally", () => {
  const book = createOrdersBook();
  book.submit({ ...order, customerName: '=HYPERLINK("x")' });

  const cells = book.batches[0]
    .flatMap((request) => request.updateCells?.rows[0].values ?? [])
    .map((cell) => Object.keys(cell.userEnteredValue)[0]);
  assert.ok(!cells.includes("formulaValue"));
  assert.equal(book.state.rows[1][3], '=HYPERLINK("x")');
});

test("appends a grid row when the sheet is full", () => {
  const book = createOrdersBook({ maxRows: 1 });

  assert.deepEqual(book.submit(order), { ok: true, status: "created" });
  assert.equal(book.state.rows[1][0], order.orderId);
  assert.ok(book.batches[0][0].appendDimension);
});

test("rejects incomplete payloads without writing", () => {
  const book = createOrdersBook();

  for (const payload of [
    undefined,
    {},
    { ...order, phone: "" },
    { ...order, paymentLabel: "  " },
    { ...order, languageLabel: "" },
    { ...order, paidAt: "not a date" },
    { ...order, orderId: 1 },
    { ...withSums, amountTotal: "282.99" },
    { ...withSums, amountTotal: 282.99 },
    { ...withSums, amountRefunded: -1 },
    { ...order, amountTotal: 28_299 },
  ]) {
    assert.deepEqual(book.submit(payload), {
      ok: false,
      code: "invalid_payload",
    });
  }
  assert.equal(book.batches.length, 0);
});

test("reports a busy lock without writing", () => {
  const book = createOrdersBook({ busy: true });

  assert.deepEqual(book.submit(order), { ok: false, code: "storage_busy" });
  assert.equal(book.batches.length, 0);
});

test("locates an order's current row without writing", () => {
  const book = createOrdersBook();
  book.submit({ ...order, orderId: "ord_a" });
  book.submit({ ...order, orderId: "ord_b" });
  const writes = book.batches.length;

  assert.deepEqual(book.submit({ orderId: "ord_b" }, "order.locate"), {
    ok: true,
    status: "found",
    row: 3,
    sheetId: 0,
  });
  assert.deepEqual(book.submit({ orderId: "ord_c" }, "order.locate"), {
    ok: true,
    status: "missing",
  });
  assert.deepEqual(book.submit({}, "order.locate"), {
    ok: false,
    code: "invalid_payload",
  });
  assert.equal(book.batches.length, writes);
});

test("still rejects unknown actions", () => {
  const book = createOrdersBook();

  assert.deepEqual(book.submit(order, "order.delete"), {
    ok: false,
    code: "unsupported_action",
  });
});
