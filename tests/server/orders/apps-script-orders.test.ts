import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";
import { ORDERS_LAST_COLUMN } from "../../../src/server/integrations/sheets";

const secret = "orders-apps-script-test-secret";
const source = readFileSync(
  new URL("../../../scripts/google-orders/Code.gs", import.meta.url),
  "utf8",
);

// The owner's A–B, then the site's C–N.
const header = [
  "Статус заказа",
  "Трек-номер",
  "№ заказа",
  "Дата оплаты",
  "Что изготовить",
  "Пункт InPost",
  "Покупатель",
  "Телефон",
  "Эл. почта",
  "NIP",
  "Язык",
  "Оплата",
  "Сумма",
  "Возвращено",
];
const at = (name: string) => header.indexOf(name);

test("the site's idea of the last column matches the book's header", () => {
  assert.equal(String.fromCharCode(64 + header.length), ORDERS_LAST_COLUMN);
});

const order = {
  orderId: "ord_demo_001",
  paidAt: "2026-11-18T12:00:00.000Z",
  itemsLabel:
    "Base · ошейник · чёрный · S × 1\nBase · поводок · чёрный · 1,5 м × 1",
  customerName: "Anna Nowak",
  phone: "+48 500 000 000",
  email: "anna@example.com",
  nip: "1234563218",
  languageLabel: "Польский",
  pickupPointLabel: "WAW-DEMO · Adres testowy",
  paymentLabel: "Оплачено",
};
// The site sends the sums too, in grosze.
const withSums = { ...order, amountTotal: 28_299, amountRefunded: 0 };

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
    fields: string;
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
      // The header, or the order numbers in C.
      if (row === 1) {
        assert.deepEqual([column, height, width], [1, 1, header.length]);
        return { getValues: () => [state.rows[0].slice(0, width)] };
      }
      assert.deepEqual([row, column, width], [2, at("№ заказа") + 1, 1]);
      return {
        getValues: () =>
          state.rows
            .slice(1, 1 + height)
            .map((cells) => [cells[at("№ заказа")] ?? ""]),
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

test("creates a row: «Новый» in A, the site's columns from C", () => {
  const book = createOrdersBook();

  assert.deepEqual(book.submit(withSums), { ok: true, status: "created" });

  const row = book.state.rows[1];
  assert.equal(row[at("Статус заказа")], "Новый");
  assert.equal(row[at("Трек-номер")], undefined);
  assert.equal(row[at("№ заказа")], order.orderId);
  assert.equal(typeof row[at("Дата оплаты")], "number");
  assert.deepEqual(row.slice(at("Что изготовить"), at("Сумма")), [
    order.itemsLabel,
    order.pickupPointLabel,
    order.customerName,
    order.phone,
    order.email,
    order.nip,
    order.languageLabel,
    order.paymentLabel,
  ]);
  assert.deepEqual(row.slice(at("Сумма")), [282.99, 0]);
});

test("a payload without the NIP, from an older site, leaves its cell empty", () => {
  const book = createOrdersBook();
  const { nip, ...older } = withSums;
  assert.ok(nip);

  assert.deepEqual(book.submit(older), { ok: true, status: "created" });
  const row = book.state.rows[1];
  assert.equal(row[at("NIP")], "");
  assert.equal(row[at("Язык")], order.languageLabel);
});

test("writes the site's columns in one request, the sums with money format", () => {
  const book = createOrdersBook();
  book.submit(withSums);

  const [site] = book.batches[0].filter(
    (request) => request.updateCells?.start.columnIndex === at("№ заказа"),
  );
  const cells = site.updateCells!.rows[0].values;
  assert.equal(cells.length, header.length - at("№ заказа"));
  assert.equal(
    site.updateCells!.fields,
    "userEnteredValue,userEnteredFormat.numberFormat",
  );
  for (const cell of cells.slice(-2)) {
    assert.deepEqual(cell.userEnteredFormat?.numberFormat, {
      type: "NUMBER",
      pattern: '#,##0.00" zł";-#,##0.00" zł";""',
    });
  }
});

test("a later sync keeps the owner's status and tracking number", () => {
  const book = createOrdersBook();
  book.submit(withSums);
  book.state.rows[1][at("Статус заказа")] = "Отправлен";
  book.state.rows[1][at("Трек-номер")] = "TRACK-123";

  assert.deepEqual(
    book.submit({
      ...withSums,
      paymentLabel: "Частичный возврат",
      amountRefunded: 5000,
    }),
    { ok: true, status: "updated" },
  );

  assert.equal(book.state.rows.length, 2);
  const row = book.state.rows[1];
  assert.deepEqual(row.slice(0, 2), ["Отправлен", "TRACK-123"]);
  assert.equal(row[at("Оплата")], "Частичный возврат");
  assert.deepEqual(row.slice(at("Сумма")), [282.99, 50]);
});

test("a payload without sums, from an older site, leaves M and N alone", () => {
  const book = createOrdersBook();
  book.submit(withSums);

  assert.deepEqual(book.submit(order), { ok: true, status: "updated" });
  assert.deepEqual(book.state.rows[1].slice(at("Сумма")), [282.99, 0]);
  for (const request of book.batches[1]) {
    const { start, rows } = request.updateCells!;
    assert.ok(start.columnIndex + rows[0].values.length <= at("Сумма"));
  }
});

test("a sheet with another header is left alone until it is set up anew", () => {
  // The layout before the owner's columns moved to the left.
  const older = [...header.slice(2, 11), ...header.slice(0, 2), "Сумма"];
  const book = createOrdersBook({ rows: [older] });

  assert.deepEqual(book.submit(withSums), {
    ok: false,
    code: "sheet_layout_mismatch",
  });
  assert.equal(book.batches.length, 0);
});

test("a repeated identical call changes nothing but reports an update", () => {
  const book = createOrdersBook();
  book.submit(withSums);
  const before = structuredClone(book.state.rows);

  assert.deepEqual(book.submit(withSums), { ok: true, status: "updated" });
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
    book.state.rows.slice(1).map((row) => row[at("№ заказа")]),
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
  assert.equal(book.state.rows[1][at("Покупатель")], '=HYPERLINK("x")');
});

test("appends a grid row when the sheet is full", () => {
  const book = createOrdersBook({ maxRows: 1 });

  assert.deepEqual(book.submit(order), { ok: true, status: "created" });
  assert.equal(book.state.rows[1][at("№ заказа")], order.orderId);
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
