import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";

const source = readFileSync(
  new URL("../../../scripts/google-orders/Code.gs", import.meta.url),
  "utf8",
);

const ORDERS = "Заказы";
const RESTOCK = "Заявки на поступление";
const SUMMARY = "Итоги";
const SITE_NOTE = "Заполняет сайт: правка вручную перезапишется";
const SUMMARY_NOTE = "Считает таблица: правка вручную пропадёт при настройке";

const orderHeader = [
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
  "Фирма",
  "Язык",
  "Оплата",
  "Сумма",
  "Возвращено",
];
const restockHeader = [
  "Статус",
  "Дата заявки",
  "Товар",
  "Эл. почта",
  "Язык письма",
];

type Request = Record<string, Record<string, unknown>>;
type SheetState = {
  header?: string[];
  lastRow?: number;
  conditionalFormats?: unknown[];
  protectedRanges?: unknown[];
  basicFilter?: Record<string, unknown>;
};

// A book with the given sheets (missing ones are added by the setup),
// recording what setupOrderBook asks of it. rejects: the separators the
// book reads as broken formulas.
function runSetup({
  sheets = {
    [ORDERS]: {},
    [RESTOCK]: {},
    [SUMMARY]: {},
  } as Record<string, SheetState>,
  rejects = "",
} = {}) {
  const calls: string[] = [];
  const batches: Request[][] = [];
  const formulas: string[][] = [];
  const ids = new Map<string, number>();
  const states = new Map<number, SheetState>();

  const sheet = (name: string) => {
    if (!ids.has(name)) {
      ids.set(name, ids.size * 10);
      states.set(ids.get(name)!, sheets[name] ?? {});
    }
    const id = ids.get(name)!;
    const state = () => states.get(id)!;
    return {
      getSheetId: () => id,
      getName: () => name,
      getLastRow: () => state().lastRow ?? (state().header ? 1 : 0),
      getRange(row: number, column: number, height: number, width: number) {
        if (row === 1) {
          assert.deepEqual([column, height], [1, 1]);
          return {
            getValues: () => [
              Array.from(
                { length: width },
                (_, i) => state().header?.[i] ?? "",
              ),
            ],
          };
        }
        assert.equal(name, SUMMARY);
        assert.deepEqual([row, column, width], [2, 2, 1]);
        let written: string[] = [];
        return {
          setFormulas(values: string[][]) {
            assert.equal(values.length, height);
            written = values.map(([formula]) => formula);
            formulas.push(written);
          },
          getDisplayValues: () =>
            written.map((formula) => [
              [...rejects].some((separator) => formula.includes(separator))
                ? "#ERROR!"
                : "1",
            ]),
        };
      },
    };
  };

  const book = createContext({
    console: { log: () => {} },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key: string) =>
          key === "SPREADSHEET_ID" ? "book-id" : null,
      }),
    },
    SpreadsheetApp: {
      openById: () => ({
        getId: () => "book-id",
        getSheetByName: (name: string) => (name in sheets ? sheet(name) : null),
        insertSheet: (name: string) => {
          calls.push(`insert ${name}`);
          return sheet(name);
        },
      }),
      flush: () => calls.push("flush"),
    },
    Sheets: {
      Spreadsheets: {
        get: (id: string) => {
          assert.equal(id, "book-id");
          calls.push("get");
          return {
            sheets: [...states].map(([sheetId, state]) => ({
              properties: { sheetId },
              ...state,
            })),
          };
        },
        batchUpdate: ({ requests }: { requests: Request[] }, id: string) => {
          assert.equal(id, "book-id");
          calls.push("batchUpdate");
          batches.push(structuredClone(requests));
        },
      },
    },
  });
  runInContext(source, book);
  return {
    run: () => book.setupOrderBook(),
    calls,
    formulas,
    requests: () => batches[0],
    id: (name: string) => ids.get(name)!,
  };
}

const ofKind = (requests: Request[], kind: string) =>
  requests.filter((request) => kind in request).map((request) => request[kind]);

// The requests of one kind that touch one sheet.
const forSheet = (requests: Request[], kind: string, sheetId: number) =>
  ofKind(requests, kind).filter((request) => {
    const target = (request.range ??
      request.start ??
      (request.rule as { ranges?: unknown[] } | undefined)?.ranges?.[0] ??
      (request.protectedRange as { range?: unknown } | undefined)?.range ??
      (request.filter as { range?: unknown } | undefined)?.range ??
      request.properties) as { sheetId: number };
    return target.sheetId === sheetId;
  });

const headerWrites = (
  book: ReturnType<typeof runSetup>,
  name: string,
): string[][] =>
  (
    forSheet(book.requests(), "updateCells", book.id(name)) as {
      start: { rowIndex: number };
      rows: { values: { userEnteredValue: { stringValue: string } }[] }[];
    }[]
  )
    .filter(({ start }) => start.rowIndex === 0)
    .map(({ rows }) =>
      rows[0].values.map((cell) => cell.userEnteredValue.stringValue),
    );

test("a new book gets all three sheets, each with its header", () => {
  const book = runSetup({ sheets: {} });
  assert.match(book.run(), /^Готово/);

  // The sheets exist before the Sheets API is asked about them.
  assert.deepEqual(book.calls.slice(0, 5), [
    `insert ${ORDERS}`,
    `insert ${RESTOCK}`,
    `insert ${SUMMARY}`,
    "flush",
    "get",
  ]);
  assert.deepEqual(headerWrites(book, ORDERS), [orderHeader]);
  assert.deepEqual(headerWrites(book, RESTOCK), [restockHeader]);
  assert.deepEqual(headerWrites(book, SUMMARY), [["Показатель", "Значение"]]);
});

test("a sheet already in this layout keeps its header and rows", () => {
  const book = runSetup({
    sheets: {
      [ORDERS]: { header: orderHeader, lastRow: 40 },
      [RESTOCK]: { header: restockHeader, lastRow: 3 },
      [SUMMARY]: {},
    },
  });
  book.run();

  assert.deepEqual(headerWrites(book, ORDERS), []);
  assert.deepEqual(headerWrites(book, RESTOCK), []);
});

test("a sheet in another layout is refused while it has rows", () => {
  // The order before the owner's columns moved to the left.
  const older = [...orderHeader.slice(2, 11), ...orderHeader.slice(0, 2)];
  const book = runSetup({
    sheets: { [ORDERS]: { header: older, lastRow: 12 } },
  });

  assert.throws(() => book.run(), /«Заказы»: колонки в другом порядке/);
  assert.ok(!book.calls.includes("batchUpdate"));

  // Cleared, it gets the new header.
  const cleared = runSetup({
    sheets: { [ORDERS]: { header: older, lastRow: 1 } },
  });
  cleared.run();
  assert.deepEqual(headerWrites(cleared, ORDERS), [orderHeader]);
});

test("the status lists sit in A, the site's own status first, and only warn", () => {
  const book = runSetup();
  book.run();
  const listOf = (name: string) =>
    forSheet(book.requests(), "setDataValidation", book.id(name))[0] as {
      range: Record<string, number>;
      rule: {
        condition: { values: { userEnteredValue: string }[] };
        strict: boolean;
      };
    };
  const names = (name: string) =>
    listOf(name).rule.condition.values.map((value) => value.userEnteredValue);

  // «Новый» is what the site writes on a new order.
  assert.deepEqual(names(ORDERS), [
    "Новый",
    "В изготовлении",
    "Готов к отправке",
    "Отправлен",
    "Возврат",
    "Отменён",
  ]);
  // «Ожидает» is what the site reads as an open restock request.
  assert.deepEqual(names(RESTOCK), ["Ожидает", "Уведомили"]);
  for (const name of [ORDERS, RESTOCK]) {
    const { range, rule } = listOf(name);
    assert.deepEqual(range, {
      sheetId: book.id(name),
      startRowIndex: 1,
      startColumnIndex: 0,
      endColumnIndex: 1,
    });
    assert.equal(rule.strict, false);
  }
});

test("every status colours its whole row", () => {
  const book = runSetup();
  book.run();
  const rulesOf = (name: string) =>
    forSheet(book.requests(), "addConditionalFormatRule", book.id(name)).map(
      (request) =>
        request.rule as {
          ranges: Record<string, number>[];
          booleanRule: {
            condition: { values: { userEnteredValue: string }[] };
            format: Record<string, unknown>;
          };
        },
    );
  const formulas = (name: string) =>
    rulesOf(name).map(
      (rule) => rule.booleanRule.condition.values[0].userEnteredValue,
    );

  assert.deepEqual(formulas(ORDERS), [
    '=$A2="Новый"',
    '=$A2="В изготовлении"',
    '=$A2="Готов к отправке"',
    '=$A2="Отправлен"',
    '=$A2="Возврат"',
    '=$A2="Отменён"',
  ]);
  const orders = rulesOf(ORDERS);
  assert.equal(orders[0].ranges[0].endColumnIndex, 15);
  assert.deepEqual(orders[0].booleanRule.format, {
    backgroundColor: { red: 1, green: 242 / 255, blue: 204 / 255 },
  });
  assert.deepEqual(orders[5].booleanRule.format, {
    textFormat: {
      foregroundColor: { red: 128 / 255, green: 128 / 255, blue: 128 / 255 },
      strikethrough: true,
    },
  });

  assert.deepEqual(formulas(RESTOCK), ['=$A2="Ожидает"', '=$A2="Уведомили"']);
  assert.equal(rulesOf(RESTOCK)[0].ranges[0].endColumnIndex, 5);
});

test("a second run replaces only what an earlier one set", () => {
  const rule = (formula: string, type = "CUSTOM_FORMULA") => ({
    booleanRule: {
      condition: { type, values: [{ userEnteredValue: formula }] },
    },
  });
  const book = runSetup({
    sheets: {
      [ORDERS]: {
        header: orderHeader,
        conditionalFormats: [
          // One from the script before the columns moved.
          rule('=$J2="Отправлен"'),
          rule("x", "TEXT_CONTAINS"),
          rule('=$A2="Новый"'),
        ],
        protectedRanges: [
          { protectedRangeId: 11, description: "Своя защита" },
          { protectedRangeId: 12, description: SITE_NOTE },
        ],
      },
      [RESTOCK]: {},
      [SUMMARY]: {
        protectedRanges: [{ protectedRangeId: 13, description: SUMMARY_NOTE }],
      },
    },
  });
  book.run();
  const requests = book.requests();

  // From the last index down, so the earlier index still holds its rule.
  assert.deepEqual(ofKind(requests, "deleteConditionalFormatRule"), [
    { sheetId: book.id(ORDERS), index: 2 },
    { sheetId: book.id(ORDERS), index: 0 },
  ]);
  assert.deepEqual(ofKind(requests, "deleteProtectedRange"), [
    { protectedRangeId: 12 },
    { protectedRangeId: 13 },
  ]);
  const firstAdd = requests.findIndex(
    (request) => "addConditionalFormatRule" in request,
  );
  const firstDelete = requests.findIndex(
    (request) => "deleteConditionalFormatRule" in request,
  );
  assert.ok(firstDelete < firstAdd);
});

test("the owner's filter keeps its conditions and covers the whole table", () => {
  const filterSpecs = [
    { columnIndex: 0, filterCriteria: { hiddenValues: ["Отправлен"] } },
  ];
  const book = runSetup({
    sheets: {
      [ORDERS]: {
        basicFilter: {
          range: { sheetId: 0, startColumnIndex: 0, endColumnIndex: 11 },
          filterSpecs,
        },
      },
      [RESTOCK]: {},
      [SUMMARY]: {},
    },
  });
  book.run();

  assert.deepEqual(
    ofKind(book.requests(), "setBasicFilter").map((request) => request.filter),
    [
      {
        range: {
          sheetId: book.id(ORDERS),
          startRowIndex: 0,
          startColumnIndex: 0,
          endColumnIndex: 15,
        },
        filterSpecs,
      },
      {
        range: {
          sheetId: book.id(RESTOCK),
          startRowIndex: 0,
          startColumnIndex: 0,
          endColumnIndex: 5,
        },
      },
    ],
  );
});

test("freezes, sizes and formats the sheets, and guards the site's columns", () => {
  const book = runSetup();
  book.run();
  const requests = book.requests();

  const frozen = ofKind(requests, "updateSheetProperties").map((update) => {
    const { sheetId, gridProperties } = update.properties as {
      sheetId: number;
      gridProperties: Record<string, number>;
    };
    return [
      sheetId,
      gridProperties.frozenRowCount,
      gridProperties.frozenColumnCount,
    ];
  });
  // «Заказы» keeps the status, tracking number and order number in view.
  assert.deepEqual(frozen, [
    [book.id(ORDERS), 1, 3],
    [book.id(RESTOCK), 1, 0],
    [book.id(SUMMARY), 1, 0],
  ]);

  const widths = (name: string) =>
    forSheet(requests, "updateDimensionProperties", book.id(name)).map(
      (update) => (update.properties as { pixelSize: number }).pixelSize,
    );
  assert.equal(widths(ORDERS).length, 15);
  assert.equal(widths(RESTOCK).length, 5);
  assert.equal(widths(SUMMARY).length, 2);

  const formatOf = (start: number, end: number) =>
    (
      forSheet(requests, "repeatCell", book.id(ORDERS)) as {
        range: Record<string, number>;
        cell: { userEnteredFormat: Record<string, unknown> };
      }[]
    )
      .filter(
        ({ range }) =>
          range.startRowIndex === 1 &&
          range.startColumnIndex === start &&
          range.endColumnIndex === end,
      )
      .map(({ cell }) => cell.userEnteredFormat);
  // Text sits at the top of every cell.
  assert.deepEqual(formatOf(0, 15), [{ verticalAlignment: "TOP" }]);
  // A typed tracking number stays text, all its digits kept.
  assert.deepEqual(formatOf(1, 2), [
    { numberFormat: { type: "TEXT", pattern: "@" } },
  ]);
  assert.deepEqual(formatOf(13, 15), [
    {
      numberFormat: {
        type: "NUMBER",
        pattern: '#,##0.00" zł";-#,##0.00" zł";""',
      },
    },
  ]);
  // «Что изготовить», «Пункт InPost» and «Фирма» wrap.
  assert.deepEqual(formatOf(4, 5), [{ wrapStrategy: "WRAP" }]);
  assert.deepEqual(formatOf(5, 6), [{ wrapStrategy: "WRAP" }]);
  assert.deepEqual(formatOf(10, 11), [{ wrapStrategy: "WRAP" }]);

  const guarded = (
    ofKind(requests, "addProtectedRange") as {
      protectedRange: {
        range: Record<string, number>;
        description: string;
        warningOnly: boolean;
      };
    }[]
  ).map(({ protectedRange: { range, description, warningOnly } }) => {
    assert.equal(warningOnly, true);
    return [
      range.sheetId,
      range.startRowIndex,
      range.endRowIndex ?? null,
      range.startColumnIndex,
      range.endColumnIndex,
      description,
    ];
  });
  assert.deepEqual(guarded, [
    // The header and the site's C–O; the owner's A and B stay free.
    [book.id(ORDERS), 0, 1, 0, 15, SITE_NOTE],
    [book.id(ORDERS), 1, null, 2, 15, SITE_NOTE],
    // The header and B–E; «Статус» in A is the owner's.
    [book.id(RESTOCK), 0, 1, 0, 5, SITE_NOTE],
    [book.id(RESTOCK), 1, null, 1, 5, SITE_NOTE],
    // «Итоги» as a whole.
    [book.id(SUMMARY), 0, 13, 0, 2, SUMMARY_NOTE],
  ]);
});

test("«Итоги» gets its labels and formulas over «Заказы»", () => {
  const book = runSetup();
  book.run();

  const [labels] = (
    forSheet(book.requests(), "updateCells", book.id(SUMMARY)) as {
      start: { rowIndex: number };
      rows: {
        values: [
          { userEnteredValue: { stringValue: string } },
          { userEnteredFormat: { numberFormat: { pattern: string } } },
        ];
      }[];
    }[]
  ).filter(({ start }) => start.rowIndex === 1);
  const rows = labels.rows.map(({ values: [label, value] }) => [
    label.userEnteredValue.stringValue,
    value.userEnteredFormat.numberFormat.pattern,
  ]);
  assert.equal(rows.length, 12);
  assert.deepEqual(rows[0], ["Заказов всего", "0"]);
  assert.deepEqual(rows[1], ["Выручка всего", '#,##0.00" zł"']);
  assert.deepEqual(rows[9], ["Ждут: Новый", "0"]);

  // Written once, the en_US way, when the book accepts it.
  assert.equal(book.formulas.length, 1);
  const [formulas] = book.formulas;
  assert.equal(formulas[0], "=COUNTA('Заказы'!C2:C)");
  assert.equal(formulas[1], "=SUM('Заказы'!N2:N)");
  assert.equal(formulas[2], "=SUM('Заказы'!O2:O)");
  assert.equal(
    formulas[5],
    "=SUMIFS('Заказы'!N2:N,'Заказы'!D2:D,\">=\"&EOMONTH(TODAY(),-1)+1," +
      "'Заказы'!D2:D,\"<\"&EOMONTH(TODAY(),0)+1)",
  );
  assert.equal(formulas[9], "=COUNTIF('Заказы'!A2:A,\"Новый\")");
});

test("a book that reads «,» as broken gets the formulas with «;»", () => {
  const book = runSetup({ rejects: "," });
  book.run();

  assert.equal(book.formulas.length, 2);
  for (const formula of book.formulas[1]) assert.ok(!formula.includes(","));
  assert.equal(book.formulas[1][4], "=IFERROR(B3/B2;0)");

  const stubborn = runSetup({ rejects: ",;" });
  assert.throws(() => stubborn.run(), /summary_formulas_rejected/);
});
