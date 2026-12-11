import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";

const source = readFileSync(
  new URL("../../../scripts/google-orders/Code.gs", import.meta.url),
  "utf8",
);

const ORDERS = 0;
const RESTOCK = 7;
const SITE_NOTE = "Заполняет сайт: правка вручную перезапишется";

type Request = Record<string, Record<string, unknown>>;
type SheetState = {
  conditionalFormats?: unknown[];
  protectedRanges?: unknown[];
  basicFilter?: Record<string, unknown>;
};

// A book whose current state is given, recording what setupOrderBook asks.
function runSetup({
  sums = ["", ""] as string[],
  orders = {} as SheetState,
} = {}) {
  const batches: Request[][] = [];
  const sheet = (sheetId: number) => ({
    getSheetId: () => sheetId,
    getParent: () => ({ getId: () => "book-id" }),
    getRange(row: number, column: number, height: number, width: number) {
      assert.deepEqual([row, column, height, width], [1, 12, 1, 2]);
      return { getValues: () => [sums] };
    },
  });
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
        getSheetByName: (name: string) =>
          ({
            Заказы: sheet(ORDERS),
            "Заявки на поступление": sheet(RESTOCK),
          })[name] ?? null,
      }),
    },
    Sheets: {
      Spreadsheets: {
        get: (id: string) => {
          assert.equal(id, "book-id");
          return {
            sheets: [
              { properties: { sheetId: RESTOCK } },
              { properties: { sheetId: ORDERS }, ...orders },
            ],
          };
        },
        batchUpdate: ({ requests }: { requests: Request[] }, id: string) => {
          assert.equal(id, "book-id");
          batches.push(structuredClone(requests));
        },
      },
    },
  });
  runInContext(source, book);
  const result = book.setupOrderBook();
  assert.equal(batches.length, 1);
  return { result, requests: batches[0] };
}

const ofKind = (requests: Request[], kind: string) =>
  requests.filter((request) => kind in request).map((request) => request[kind]);

const statusFormula = (rule: unknown) =>
  (
    rule as {
      booleanRule: { condition: { values: { userEnteredValue: string }[] } };
    }
  ).booleanRule.condition.values[0].userEnteredValue;

test("«Статус заказа» lists the statuses, «Новый» first, and only warns", () => {
  const { result, requests } = runSetup();
  const [orders, restock] = ofKind(requests, "setDataValidation") as {
    range: Record<string, number>;
    rule: {
      condition: { type: string; values: { userEnteredValue: string }[] };
      strict: boolean;
    };
  }[];

  assert.match(result, /^Готово/);
  // J2:J, open-ended so rows for new orders get the list too.
  assert.deepEqual(orders.range, {
    sheetId: ORDERS,
    startRowIndex: 1,
    startColumnIndex: 9,
    endColumnIndex: 10,
  });
  // «Новый» is what the site writes on a new order (saveOrderRow).
  assert.deepEqual(
    orders.rule.condition.values.map((value) => value.userEnteredValue),
    [
      "Новый",
      "В изготовлении",
      "Готов к отправке",
      "Отправлен",
      "Возврат",
      "Отменён",
    ],
  );
  assert.equal(orders.rule.strict, false);

  // «Ожидает» is what the site reads as an open restock request.
  assert.deepEqual(restock.range, {
    sheetId: RESTOCK,
    startRowIndex: 1,
    startColumnIndex: 4,
    endColumnIndex: 5,
  });
  assert.deepEqual(
    restock.rule.condition.values.map((value) => value.userEnteredValue),
    ["Ожидает", "Уведомили"],
  );
  assert.equal(restock.rule.strict, false);
});

test("every status colours its whole row", () => {
  const { requests } = runSetup();
  const rules = ofKind(requests, "addConditionalFormatRule") as {
    index: number;
    rule: {
      ranges: unknown[];
      booleanRule: { format: Record<string, unknown> };
    };
  }[];

  assert.deepEqual(
    rules.map(({ rule }) => statusFormula(rule)),
    [
      '=$J2="Новый"',
      '=$J2="В изготовлении"',
      '=$J2="Готов к отправке"',
      '=$J2="Отправлен"',
      '=$J2="Возврат"',
      '=$J2="Отменён"',
    ],
  );
  for (const { rule } of rules) {
    assert.deepEqual(rule.ranges, [
      {
        sheetId: ORDERS,
        startRowIndex: 1,
        startColumnIndex: 0,
        endColumnIndex: 13,
      },
    ]);
  }
  assert.deepEqual(rules[0].rule.booleanRule.format, {
    backgroundColor: { red: 1, green: 242 / 255, blue: 204 / 255 },
  });
  assert.deepEqual(rules[5].rule.booleanRule.format, {
    textFormat: {
      foregroundColor: { red: 128 / 255, green: 128 / 255, blue: 128 / 255 },
      strikethrough: true,
    },
  });
});

test("a second run replaces only what the first one set", () => {
  const ownRule = {
    ranges: [{ sheetId: ORDERS }],
    booleanRule: {
      condition: { type: "TEXT_CONTAINS", values: [{ userEnteredValue: "x" }] },
    },
  };
  const earlierRule = {
    ranges: [{ sheetId: ORDERS }],
    booleanRule: {
      condition: {
        type: "CUSTOM_FORMULA",
        values: [{ userEnteredValue: '=$J2="Отправлен"' }],
      },
    },
  };
  const { requests } = runSetup({
    orders: {
      conditionalFormats: [earlierRule, ownRule, earlierRule],
      protectedRanges: [
        { protectedRangeId: 11, description: "Своя защита" },
        { protectedRangeId: 12, description: SITE_NOTE },
      ],
    },
  });

  // From the last index down, so the earlier index still holds its rule.
  assert.deepEqual(ofKind(requests, "deleteConditionalFormatRule"), [
    { sheetId: ORDERS, index: 2 },
    { sheetId: ORDERS, index: 0 },
  ]);
  assert.deepEqual(ofKind(requests, "deleteProtectedRange"), [
    { protectedRangeId: 12 },
  ]);
  // The removals come before anything is added.
  const firstAdd = requests.findIndex(
    (request) => "addConditionalFormatRule" in request,
  );
  const lastDelete = requests.findLastIndex(
    (request) =>
      "deleteConditionalFormatRule" in request ||
      "deleteProtectedRange" in request,
  );
  assert.ok(lastDelete < firstAdd);
});

test("the owner's filter keeps its conditions and grows to the sums", () => {
  const filterSpecs = [
    { columnIndex: 9, filterCriteria: { hiddenValues: ["Отправлен"] } },
  ];
  const { requests } = runSetup({
    orders: {
      basicFilter: {
        range: { sheetId: ORDERS, startColumnIndex: 0, endColumnIndex: 11 },
        filterSpecs,
      },
    },
  });

  assert.deepEqual(ofKind(requests, "setBasicFilter"), [
    {
      filter: {
        // The whole table: the header and every row below it.
        range: {
          sheetId: ORDERS,
          startRowIndex: 0,
          startColumnIndex: 0,
          endColumnIndex: 13,
        },
        filterSpecs,
      },
    },
  ]);
});

test("names L and M only where the header is still empty", () => {
  const named = (sums: string[]) =>
    (
      ofKind(runSetup({ sums }).requests, "updateCells") as {
        start: { rowIndex: number; columnIndex: number };
        rows: { values: { userEnteredValue: { stringValue: string } }[] }[];
      }[]
    ).map(({ start, rows }) => [
      start.rowIndex,
      start.columnIndex,
      rows[0].values[0].userEnteredValue.stringValue,
    ]);

  assert.deepEqual(named(["", " "]), [
    [0, 11, "Сумма"],
    [0, 12, "Возвращено"],
  ]);
  assert.deepEqual(named(["", "Свой заголовок"]), [[0, 11, "Сумма"]]);
  assert.deepEqual(named(["Сумма", "Возвращено"]), []);
});

test("formats, wraps, freezes the headers and guards the site's columns", () => {
  const { requests } = runSetup();
  const repeats = ofKind(requests, "repeatCell") as {
    range: { startColumnIndex: number; endColumnIndex: number };
    cell: { userEnteredFormat: Record<string, unknown> };
  }[];
  const formatOf = (start: number, end: number) =>
    repeats.find(
      ({ range }) =>
        range.startColumnIndex === start && range.endColumnIndex === end,
    )?.cell.userEnteredFormat;

  assert.deepEqual(formatOf(11, 13), {
    numberFormat: {
      type: "NUMBER",
      pattern: '#,##0.00" zł";-#,##0.00" zł";""',
    },
  });
  // A typed tracking number stays text, all its digits kept.
  assert.deepEqual(formatOf(10, 11), {
    numberFormat: { type: "TEXT", pattern: "@" },
  });
  assert.deepEqual(formatOf(2, 3), { wrapStrategy: "WRAP" });
  assert.deepEqual(formatOf(7, 8), { wrapStrategy: "WRAP" });

  assert.deepEqual(
    ofKind(requests, "updateSheetProperties").map(
      (update) => (update.properties as { sheetId: number }).sheetId,
    ),
    [ORDERS, RESTOCK],
  );

  const guarded = (
    ofKind(requests, "addProtectedRange") as {
      protectedRange: {
        range: Record<string, number>;
        description: string;
        warningOnly: boolean;
      };
    }[]
  ).map(({ protectedRange }) => {
    assert.equal(protectedRange.description, SITE_NOTE);
    assert.equal(protectedRange.warningOnly, true);
    const { startRowIndex, startColumnIndex, endColumnIndex } =
      protectedRange.range;
    return [startRowIndex, startColumnIndex, endColumnIndex];
  });
  // The header, A–I and L–M; the owner's J and K stay free.
  assert.deepEqual(guarded, [
    [0, 0, 13],
    [1, 0, 9],
    [1, 11, 13],
  ]);
});
