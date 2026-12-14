// The owner's order book: a web app the Next.js server posts signed
// requests to (doPost), and setupOrderBook, run by hand from the Apps Script
// editor to make a book ready. The same script goes into each book, the
// owner's and the test one.

// ---------------------------------------------------------------------------
// The book's layout
// ---------------------------------------------------------------------------
// Two sheets the site writes to and one of totals. In each, the owner's
// columns come first and the site's follow. The site writes by position, so
// it leaves alone a sheet whose header row differs (hasLayout) until
// setupOrderBook has made it anew. Columns are [header, width in pixels].

const ORDERS_SHEET = "Заказы";
const ORDER_COLUMNS = [
  // The owner's: the status the site sets to «Новый» once, on creation, and
  // the tracking number, typed in together when the parcel goes out.
  ["Статус заказа", 150],
  ["Трек-номер", 200],
  // The site's, from C on, written in one go with the current order state
  // every time, so a repeated call is safe.
  ["№ заказа", 160],
  ["Дата оплаты", 115],
  ["Что изготовить", 330],
  ["Пункт InPost", 230],
  ["Покупатель", 150],
  ["Телефон", 120],
  ["Эл. почта", 200],
  // For a VAT invoice, empty when the shopper bought for themselves.
  ["NIP", 110],
  ["Фирма", 230],
  ["Язык", 95],
  ["Оплата", 130],
  ["Сумма", 100],
  ["Возвращено", 105],
];
// Where the site's columns start: C, the order number.
const ORDER_SITE_COLUMN = 2;

const RESTOCK_SHEET = "Заявки на поступление";
const RESTOCK_COLUMNS = [
  // The owner's after the site has set «Ожидает».
  ["Статус", 120],
  ["Дата заявки", 115],
  ["Товар", 330],
  ["Эл. почта", 200],
  ["Язык письма", 110],
];

const SUMMARY_SHEET = "Итоги";
const SUMMARY_COLUMNS = [
  ["Показатель", 230],
  ["Значение", 140],
];

// The first status, which the site sets on a new order.
const NEW_ORDER_STATUS = "Новый";
// Each status colours the whole row while it holds it.
const ORDER_STATUSES = [
  // Waits for the owner.
  { name: NEW_ORDER_STATUS, background: "#fff2cc" },
  { name: "В изготовлении", background: "#ddebf7" },
  { name: "Готов к отправке", background: "#e2efda" },
  // Done: greyed out of the way.
  { name: "Отправлен", text: "#808080" },
  { name: "Возврат", background: "#fce4ec" },
  { name: "Отменён", text: "#808080", strikethrough: true },
];
// A restock request the site still treats as open.
const OPEN_RESTOCK_STATUS = "Ожидает";
const RESTOCK_STATUSES = [
  { name: OPEN_RESTOCK_STATUS, background: "#fff2cc" },
  { name: "Уведомили", text: "#808080" },
];

// A refund of zero shows as an empty cell but still counts in a sum.
const MONEY_FORMAT = '#,##0.00" zł";-#,##0.00" zł";""';
// Totals show their zeros.
const TOTAL_FORMAT = '#,##0.00" zł"';

// Mark the protections setupOrderBook sets, so a new run replaces only them.
const SITE_COLUMNS_NOTE = "Заполняет сайт: правка вручную перезапишется";
const SUMMARY_NOTE = "Считает таблица: правка вручную пропадёт при настройке";

// ---------------------------------------------------------------------------
// Requests from the site
// ---------------------------------------------------------------------------

// Verifies the HMAC the Next.js server puts on every request.
function hasValidSignature(issuedAt, body, signature) {
  const maxAgeMs = 5 * 60 * 1000;

  if (
    !Number.isSafeInteger(issuedAt) ||
    Math.abs(Date.now() - issuedAt) > maxAgeMs ||
    typeof body !== "string" ||
    typeof signature !== "string"
  ) {
    return false;
  }

  const secret = PropertiesService.getScriptProperties().getProperty(
    "GOOGLE_SHEETS_SIGNING_SECRET",
  );
  if (!secret) return false;

  const bytes = Utilities.computeHmacSha256Signature(
    `${issuedAt}.${body}`,
    secret,
    Utilities.Charset.UTF_8,
  );
  const expected = Utilities.base64Encode(bytes);

  if (signature.length !== expected.length) return false;

  let difference = 0;
  for (let i = 0; i < expected.length; i++) {
    difference |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  }
  return difference === 0;
}

function doPost(e) {
  let request;

  try {
    request = JSON.parse(e.postData.contents);
  } catch {
    return jsonResponse({ ok: false, code: "invalid_json" });
  }

  const { issuedAt, body, signature } = request ?? {};

  if (!hasValidSignature(issuedAt, body, signature)) {
    return jsonResponse({ ok: false, code: "invalid_signature" });
  }

  let command;

  try {
    command = JSON.parse(body);
  } catch {
    return jsonResponse({ ok: false, code: "invalid_body" });
  }

  switch (command?.action) {
    case "restock.create":
      return handleRestockCreate(command.payload);
    case "order.upsert":
      return handleOrderUpsert(command.payload);
    case "order.locate":
      return handleOrderLocate(command.payload);
    default:
      return jsonResponse({ ok: false, code: "unsupported_action" });
  }
}

// Every listed field is a non-blank string.
function hasRequiredText(payload, fields) {
  return fields.every((field) => {
    const value = payload?.[field];
    return typeof value === "string" && value.trim().length > 0;
  });
}

function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

// ---------------------------------------------------------------------------
// Cells and the book
// ---------------------------------------------------------------------------

// A literal text cell: "=1+1" or a phone number with a leading zero stays
// text instead of becoming a formula or a number.
function textCell(value) {
  return { userEnteredValue: { stringValue: value } };
}

// An ISO date as a local date-time cell in the book's time zone.
function dateTimeCell(isoDate, timeZone) {
  const localDateTime = Utilities.formatDate(
    new Date(isoDate),
    timeZone,
    "yyyy-MM-dd'T'HH:mm:ss.SSS",
  );
  // Sheets stores local date and time as days since 1899-12-30.
  const sheetsEpoch = Date.UTC(1899, 11, 30);
  const millisecondsPerDay = 24 * 60 * 60 * 1000;
  const numberValue =
    (Date.parse(`${localDateTime}Z`) - sheetsEpoch) / millisecondsPerDay;

  return {
    userEnteredValue: { numberValue },
    userEnteredFormat: {
      numberFormat: { type: "DATE_TIME", pattern: "dd.mm.yyyy hh:mm" },
    },
  };
}

// Grosze as złoty, with the money format, so the cell reads right even
// before setupOrderBook has run.
function moneyCell(grosze) {
  return {
    userEnteredValue: { numberValue: grosze / 100 },
    userEnteredFormat: {
      numberFormat: { type: "NUMBER", pattern: MONEY_FORMAT },
    },
  };
}

// Cells written in one row from columnIndex on. Only their values change
// unless fields says more (the number formats of dates and sums).
function buildCellsUpdate(
  sheetId,
  rowIndex,
  columnIndex,
  cells,
  fields = "userEnteredValue",
) {
  return {
    updateCells: {
      start: { sheetId, rowIndex, columnIndex },
      rows: [{ values: cells }],
      fields,
    },
  };
}

// updateCells fails outside the sheet grid, so a write to the row just past
// the last one first appends a row.
function buildRowGrowth(sheet, rowIndex) {
  if (rowIndex < sheet.getMaxRows()) return [];
  return [
    {
      appendDimension: {
        sheetId: sheet.getSheetId(),
        dimension: "ROWS",
        length: rowIndex - sheet.getMaxRows() + 1,
      },
    },
  ];
}

function openBook() {
  const spreadsheetId =
    PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID");

  if (!spreadsheetId) {
    throw new Error("spreadsheet_id_missing");
  }

  return SpreadsheetApp.openById(spreadsheetId);
}

function getBookSheet(name, notFoundCode) {
  const sheet = openBook().getSheetByName(name);

  if (!sheet) {
    throw new Error(notFoundCode);
  }

  return sheet;
}

// Whether row 1 holds exactly these headers, in this order.
function hasLayout(sheet, columns) {
  const names = sheet.getRange(1, 1, 1, columns.length).getValues()[0];
  return columns.every(([name], index) => names[index] === name);
}

// ---------------------------------------------------------------------------
// «Заявки на поступление»
// ---------------------------------------------------------------------------

function getRestockSheet() {
  return getBookSheet(RESTOCK_SHEET, "restock_sheet_not_found");
}

function handleRestockCreate(payload) {
  const requiredFields = [
    "requestedAt",
    "productLabel",
    "email",
    "languageLabel",
    "variantKey",
  ];

  if (
    !hasRequiredText(payload, requiredFields) ||
    !Number.isFinite(Date.parse(payload.requestedAt))
  ) {
    return jsonResponse({ ok: false, code: "invalid_payload" });
  }

  try {
    return jsonResponse(saveRestockRequest(payload));
  } catch {
    return jsonResponse({ ok: false, code: "storage_error" });
  }
}

// A new request's row, A to E: «Ожидает», the date, the product, the email
// and the language to write in.
function buildRestockCells(payload, timeZone) {
  return [
    textCell(OPEN_RESTOCK_STATUS),
    dateTimeCell(payload.requestedAt, timeZone),
    ...[payload.productLabel, payload.email, payload.languageLabel].map(
      textCell,
    ),
  ];
}

function buildRestockMetadata(sheetId, rowIndex, variantKey) {
  return {
    createDeveloperMetadata: {
      developerMetadata: {
        metadataKey: "restock_variant_key",
        metadataValue: variantKey,
        visibility: "DOCUMENT",
        location: {
          dimensionRange: {
            sheetId,
            dimension: "ROWS",
            startIndex: rowIndex,
            endIndex: rowIndex + 1,
          },
        },
      },
    },
  };
}

// The same email already waits for the same variant.
function hasOpenRestockRequest(sheet, payload) {
  const matches = sheet
    .createDeveloperMetadataFinder()
    .withKey("restock_variant_key")
    .withValue(payload.variantKey)
    .withLocationType(SpreadsheetApp.DeveloperMetadataLocationType.ROW)
    .find();

  return matches.some((match) => {
    const row = match.getLocation().getRow();
    const [status, , , email] = sheet
      .getRange(row.getRow(), 1, 1, 4)
      .getValues()[0];

    return email === payload.email && status === OPEN_RESTOCK_STATUS;
  });
}

function saveRestockRequest(payload) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    return { ok: false, code: "storage_busy" };
  }

  try {
    const sheet = getRestockSheet();
    if (!hasLayout(sheet, RESTOCK_COLUMNS)) {
      return { ok: false, code: "sheet_layout_mismatch" };
    }
    if (hasOpenRestockRequest(sheet, payload)) {
      return { ok: true, status: "duplicate" };
    }

    const spreadsheet = sheet.getParent();
    const sheetId = sheet.getSheetId();
    const rowIndex = sheet.getLastRow();

    const requests = [
      ...buildRowGrowth(sheet, rowIndex),
      buildCellsUpdate(
        sheetId,
        rowIndex,
        0,
        buildRestockCells(payload, spreadsheet.getSpreadsheetTimeZone()),
        "userEnteredValue,userEnteredFormat.numberFormat",
      ),
      buildRestockMetadata(sheetId, rowIndex, payload.variantKey),
    ];

    Sheets.Spreadsheets.batchUpdate({ requests }, spreadsheet.getId());

    return { ok: true, status: "created" };
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------------------
// «Заказы»
// ---------------------------------------------------------------------------
// The site writes C to O: the order, the company for a VAT invoice, the
// payment state in a word, and the sums as numbers in złoty the owner can
// add up. A payload without the sums (from a site older than this script)
// leaves N and O as they are; one without the company leaves its cells
// empty. The owner's A and B are never overwritten, but for «Новый» on a
// new order.

function getOrdersSheet() {
  return getBookSheet(ORDERS_SHEET, "orders_sheet_not_found");
}

function handleOrderUpsert(payload) {
  const requiredFields = [
    "orderId",
    "paidAt",
    "itemsLabel",
    "customerName",
    "phone",
    "email",
    "languageLabel",
    "pickupPointLabel",
    "paymentLabel",
  ];

  if (
    !hasRequiredText(payload, requiredFields) ||
    !Number.isFinite(Date.parse(payload.paidAt)) ||
    !hasValidAmounts(payload)
  ) {
    return jsonResponse({ ok: false, code: "invalid_payload" });
  }

  try {
    return jsonResponse(saveOrderRow(payload));
  } catch {
    return jsonResponse({ ok: false, code: "storage_error" });
  }
}

// Where an order's row is now, for the Telegram button that opens the sheet
// on it. Read at the moment of the tap: the owner may sort or delete rows, so a
// row number written into the message would go stale. Reads only.
function handleOrderLocate(payload) {
  if (!hasRequiredText(payload, ["orderId"])) {
    return jsonResponse({ ok: false, code: "invalid_payload" });
  }

  try {
    const sheet = getOrdersSheet();
    const row = findOrderRow(sheet, payload.orderId);
    return jsonResponse(
      row === null
        ? { ok: true, status: "missing" }
        : { ok: true, status: "found", row, sheetId: sheet.getSheetId() },
    );
  } catch {
    return jsonResponse({ ok: false, code: "storage_error" });
  }
}

// The sums may be left out (see above); when sent, both are whole grosze.
function hasValidAmounts(payload) {
  const amounts = [payload.amountTotal, payload.amountRefunded];
  if (amounts.every((amount) => amount === undefined)) return true;
  return amounts.every((amount) => Number.isSafeInteger(amount) && amount >= 0);
}

// The site's cells, C to O (or to M without the sums).
function buildOrderCells(payload, timeZone) {
  return [
    textCell(payload.orderId),
    dateTimeCell(payload.paidAt, timeZone),
    ...[
      payload.itemsLabel,
      payload.pickupPointLabel,
      payload.customerName,
      payload.phone,
      payload.email,
      payload.nip ?? "",
      payload.companyLabel ?? "",
      payload.languageLabel,
      payload.paymentLabel,
    ].map(textCell),
    ...(payload.amountTotal === undefined
      ? []
      : [moneyCell(payload.amountTotal), moneyCell(payload.amountRefunded)]),
  ];
}

// 1-based row number of the order, or null if the sheet has no such order.
// Compares whole values in the order number column, so ord_1 never finds
// ord_10. TextFinder.findNext() is not used: it starts after the first cell
// of the range and missed an order in the first row.
function findOrderRow(sheet, orderId) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return null;

  const orderIds = sheet
    .getRange(2, ORDER_SITE_COLUMN + 1, lastRow - 1, 1)
    .getValues();
  const index = orderIds.findIndex(([value]) => String(value) === orderId);

  return index === -1 ? null : index + 2;
}

function saveOrderRow(payload) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    return { ok: false, code: "storage_busy" };
  }

  try {
    const sheet = getOrdersSheet();
    if (!hasLayout(sheet, ORDER_COLUMNS)) {
      return { ok: false, code: "sheet_layout_mismatch" };
    }
    const spreadsheet = sheet.getParent();
    const sheetId = sheet.getSheetId();
    const existingRow = findOrderRow(sheet, payload.orderId);
    const isNew = existingRow === null;
    // batchUpdate counts rows from 0; getLastRow is 1-based, so for a new
    // order it already points at the first empty row.
    const rowIndex = isNew ? sheet.getLastRow() : existingRow - 1;

    const requests = [
      ...(isNew ? buildRowGrowth(sheet, rowIndex) : []),
      buildCellsUpdate(
        sheetId,
        rowIndex,
        ORDER_SITE_COLUMN,
        buildOrderCells(payload, spreadsheet.getSpreadsheetTimeZone()),
        "userEnteredValue,userEnteredFormat.numberFormat",
      ),
    ];

    if (isNew) {
      requests.push(
        buildCellsUpdate(sheetId, rowIndex, 0, [textCell(NEW_ORDER_STATUS)]),
      );
    }

    Sheets.Spreadsheets.batchUpdate({ requests }, spreadsheet.getId());

    return { ok: true, status: isNew ? "created" : "updated" };
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------------------
// Setting up the book, by hand from the Apps Script editor
// ---------------------------------------------------------------------------
// setupOrderBook() makes a book ready for daily work. Run it in each book,
// the owner's and the test one, after pasting this version of the script.
// Running it again is safe: it replaces what it set itself and keeps the
// owner's own filters, colours and protections.
//
// Every sheet: added if missing, with its header (a sheet in another layout
// is refused while it has rows: delete or clear it first); the header is
// bold and stays in view; the columns get widths that fit them; text sits
// at the top of its cell, so a row with a long list reads from its start.
// «Заказы»: the owner's columns and the order number stay in view on a
// scroll to the side; a filter; «Статус заказа» offers the statuses above
// and colours the whole row by them (a value typed outside the list stays,
// with a warning mark); «Трек-номер» keeps a typed number as text (a
// 24-digit InPost number would otherwise turn into 6,2E+23); the sums show
// as money; long text in «Что изготовить», «Пункт InPost» and «Фирма»
// wraps; the site's columns warn before a hand edit, which the next sync
// would overwrite.
// «Заявки на поступление»: a filter; «Статус» offers «Ожидает» and
// «Уведомили» and colours the row; the site's columns warn before an edit.
// «Итоги»: totals over «Заказы» by formulas: orders, revenue, refunds, this
// month and the last, and how many orders wait in each status. A refund
// counts in the month its order was paid: the sheet has no refund date.
//
// The colours, filters and protections take ranges without an end row, so
// they also cover rows added later. The lists, formats and wrapping go on
// the rows a sheet has (1000 in a new one): if it ever grows past them, run
// this again.

function setupOrderBook() {
  const book = openBook();
  const [orders, restock, summary] = [
    ORDERS_SHEET,
    RESTOCK_SHEET,
    SUMMARY_SHEET,
  ].map((name) => book.getSheetByName(name) ?? book.insertSheet(name));
  // The sheets just added must exist for the Sheets API below.
  SpreadsheetApp.flush();

  const { sheets } = Sheets.Spreadsheets.get(book.getId(), {
    fields:
      "sheets(properties.sheetId,conditionalFormats,protectedRanges,basicFilter)",
  });
  const current = (sheet) =>
    sheets.find(
      (candidate) => candidate.properties.sheetId === sheet.getSheetId(),
    ) ?? {};

  const requests = [
    ...buildSheetSetup(orders, ORDER_COLUMNS, current(orders), {
      frozenColumns: ORDER_SITE_COLUMN + 1,
    }),
    ...buildOrdersSetup(orders, current(orders)),
    ...buildSheetSetup(restock, RESTOCK_COLUMNS, current(restock)),
    ...buildRestockSetup(restock, current(restock)),
    ...buildSheetSetup(summary, SUMMARY_COLUMNS, current(summary), {
      rewrite: true,
    }),
    ...buildSummarySetup(summary),
  ];
  Sheets.Spreadsheets.batchUpdate({ requests }, book.getId());
  writeSummaryFormulas(summary);

  const done = "Готово: «Заказы», «Заявки на поступление» и «Итоги» настроены.";
  console.log(done);
  return done;
}

// What every sheet gets; rewrite: the sheet is the script's alone, its
// header is written whatever it holds.
function buildSheetSetup(
  sheet,
  columns,
  current,
  { frozenColumns = 0, rewrite = false } = {},
) {
  const sheetId = sheet.getSheetId();
  const width = columns.length;
  return [
    // What an earlier run set: rules from the last index down, so the
    // indices still point at the same rules.
    ...(current.conditionalFormats ?? [])
      .map((rule, index) => ({ rule, index }))
      .filter(({ rule }) => isStatusRule(rule))
      .reverse()
      .map(({ index }) => ({
        deleteConditionalFormatRule: { sheetId, index },
      })),
    ...(current.protectedRanges ?? [])
      .filter((range) =>
        [SITE_COLUMNS_NOTE, SUMMARY_NOTE].includes(range.description),
      )
      .map((range) => ({
        deleteProtectedRange: { protectedRangeId: range.protectedRangeId },
      })),
    ...buildHeader(sheet, columns, rewrite),
    {
      updateSheetProperties: {
        properties: {
          sheetId,
          gridProperties: {
            frozenRowCount: 1,
            frozenColumnCount: frozenColumns,
          },
        },
        fields: "gridProperties(frozenRowCount,frozenColumnCount)",
      },
    },
    {
      repeatCell: {
        range: headerRange(sheetId, 0, width),
        cell: {
          userEnteredFormat: {
            textFormat: { bold: true },
            verticalAlignment: "MIDDLE",
          },
        },
        fields:
          "userEnteredFormat.textFormat.bold,userEnteredFormat.verticalAlignment",
      },
    },
    {
      repeatCell: {
        range: bodyRange(sheetId, 0, width),
        cell: { userEnteredFormat: { verticalAlignment: "TOP" } },
        fields: "userEnteredFormat.verticalAlignment",
      },
    },
    ...columns.map(([, pixelSize], index) => ({
      updateDimensionProperties: {
        range: {
          sheetId,
          dimension: "COLUMNS",
          startIndex: index,
          endIndex: index + 1,
        },
        properties: { pixelSize },
        fields: "pixelSize",
      },
    })),
  ];
}

// The header row, unless it is already right. A sheet in another layout
// with rows under its header is refused: the rows would end up under the
// wrong names.
function buildHeader(sheet, columns, rewrite) {
  if (!rewrite && hasLayout(sheet, columns)) return [];
  if (!rewrite && sheet.getLastRow() > 1) {
    throw new Error(
      `«${sheet.getName()}»: колонки в другом порядке, а под шапкой есть ` +
        "строки. Удалите лист или очистите его и запустите снова.",
    );
  }
  return [
    buildCellsUpdate(
      sheet.getSheetId(),
      0,
      0,
      columns.map(([name]) => textCell(name)),
    ),
  ];
}

function buildOrdersSetup(sheet, current) {
  const sheetId = sheet.getSheetId();
  const width = ORDER_COLUMNS.length;
  const column = (name) =>
    ORDER_COLUMNS.findIndex(([header]) => header === name);
  const one = (name) => bodyRange(sheetId, column(name), column(name) + 1);
  return [
    buildListValidation(one("Статус заказа"), ORDER_STATUSES),
    ...buildStatusRules(bodyRange(sheetId, 0, width), ORDER_STATUSES),
    buildNumberFormat(one("Трек-номер"), { type: "TEXT", pattern: "@" }),
    buildNumberFormat(bodyRange(sheetId, column("Сумма"), width), {
      type: "NUMBER",
      pattern: MONEY_FORMAT,
    }),
    ...[one("Что изготовить"), one("Пункт InPost"), one("Фирма")].map(
      (range) => ({
        repeatCell: {
          range,
          cell: { userEnteredFormat: { wrapStrategy: "WRAP" } },
          fields: "userEnteredFormat.wrapStrategy",
        },
      }),
    ),
    buildFilter(sheetId, width, current),
    ...[
      headerRange(sheetId, 0, width),
      bodyRange(sheetId, ORDER_SITE_COLUMN, width),
    ].map((range) => buildWarning(range, SITE_COLUMNS_NOTE)),
  ];
}

function buildRestockSetup(sheet, current) {
  const sheetId = sheet.getSheetId();
  const width = RESTOCK_COLUMNS.length;
  return [
    buildListValidation(bodyRange(sheetId, 0, 1), RESTOCK_STATUSES),
    ...buildStatusRules(bodyRange(sheetId, 0, width), RESTOCK_STATUSES),
    buildFilter(sheetId, width, current),
    ...[headerRange(sheetId, 0, width), bodyRange(sheetId, 1, width)].map(
      (range) => buildWarning(range, SITE_COLUMNS_NOTE),
    ),
  ];
}

// «Итоги»: [label, formula, money?]. The rows refer to one another (B3 is
// the revenue), so their order matters. Formulas are written the en_US way;
// writeSummaryFormulas adapts them to the book.
function summaryRows() {
  const column = (name) => {
    const letter = String.fromCharCode(
      65 + ORDER_COLUMNS.findIndex(([header]) => header === name),
    );
    return `'${ORDERS_SHEET}'!${letter}2:${letter}`;
  };
  const paid = column("Дата оплаты");
  const status = column("Статус заказа");
  // From the first day of a month to the first day of the next one.
  const inMonth = (sums, from, to) =>
    `=SUMIFS(${sums},${paid},">="&EOMONTH(TODAY(),${from})+1,` +
    `${paid},"<"&EOMONTH(TODAY(),${to})+1)`;
  const waiting = (name) => `=COUNTIF(${status},"${name}")`;
  return [
    ["Заказов всего", `=COUNTA(${column("№ заказа")})`],
    ["Выручка всего", `=SUM(${column("Сумма")})`, true],
    ["Возвращено всего", `=SUM(${column("Возвращено")})`, true],
    ["Итого без возвратов", "=B3-B4", true],
    ["Средний заказ", "=IFERROR(B3/B2,0)", true],
    ["Выручка за этот месяц", inMonth(column("Сумма"), -1, 0), true],
    ["Возвраты за этот месяц", inMonth(column("Возвращено"), -1, 0), true],
    ["Итого за этот месяц", "=B7-B8", true],
    ["Выручка за прошлый месяц", inMonth(column("Сумма"), -2, -1), true],
    [`Ждут: ${NEW_ORDER_STATUS}`, waiting(NEW_ORDER_STATUS)],
    ["В изготовлении", waiting("В изготовлении")],
    ["Готовы к отправке", waiting("Готов к отправке")],
  ];
}

// The labels and number formats; writeSummaryFormulas adds the formulas.
function buildSummarySetup(sheet) {
  const sheetId = sheet.getSheetId();
  const rows = summaryRows();
  return [
    {
      updateCells: {
        start: { sheetId, rowIndex: 1, columnIndex: 0 },
        rows: rows.map(([label, , money]) => ({
          values: [
            textCell(label),
            {
              userEnteredFormat: {
                numberFormat: money
                  ? { type: "NUMBER", pattern: TOTAL_FORMAT }
                  : { type: "NUMBER", pattern: "0" },
              },
            },
          ],
        })),
        fields: "userEnteredValue,userEnteredFormat.numberFormat",
      },
    },
    buildWarning(
      {
        sheetId,
        startRowIndex: 0,
        endRowIndex: rows.length + 1,
        startColumnIndex: 0,
        endColumnIndex: SUMMARY_COLUMNS.length,
      },
      SUMMARY_NOTE,
    ),
  ];
}

// Whether a formula takes "," or ";" between arguments depends on the
// book's locale, and Google does not say which a script must use. So the
// formulas go in with "," and are checked: if the book reads them as
// broken (#ERROR!), they go in again with ";".
function writeSummaryFormulas(sheet) {
  const formulas = summaryRows().map(([, formula]) => formula);
  const range = sheet.getRange(2, 2, formulas.length, 1);
  for (const separator of [",", ";"]) {
    range.setFormulas(
      formulas.map((formula) => [formula.replace(/,/g, separator)]),
    );
    SpreadsheetApp.flush();
    if (range.getDisplayValues().every(([value]) => value !== "#ERROR!")) {
      return separator;
    }
  }
  throw new Error("summary_formulas_rejected");
}

// Row 1 from one column to another.
function headerRange(sheetId, startColumnIndex, endColumnIndex) {
  return {
    sheetId,
    startRowIndex: 0,
    endRowIndex: 1,
    startColumnIndex,
    endColumnIndex,
  };
}

// Every row under the header, without an end.
function bodyRange(sheetId, startColumnIndex, endColumnIndex) {
  return { sheetId, startRowIndex: 1, startColumnIndex, endColumnIndex };
}

// A drop-down list; strict: false keeps a value outside it, with a warning.
function buildListValidation(range, statuses) {
  return {
    setDataValidation: {
      range,
      rule: {
        condition: {
          type: "ONE_OF_LIST",
          values: statuses.map(({ name }) => ({ userEnteredValue: name })),
        },
        strict: false,
        showCustomUi: true,
      },
    },
  };
}

// The whole row in a status's colour while column A holds it.
function buildStatusRules(range, statuses) {
  return statuses.map((status, index) => {
    const format = {};
    if (status.background) format.backgroundColor = rgb(status.background);
    if (status.text || status.strikethrough) {
      format.textFormat = {};
      if (status.text) format.textFormat.foregroundColor = rgb(status.text);
      if (status.strikethrough) format.textFormat.strikethrough = true;
    }
    return {
      addConditionalFormatRule: {
        index,
        rule: {
          ranges: [range],
          booleanRule: {
            condition: {
              type: "CUSTOM_FORMULA",
              values: [{ userEnteredValue: `=$A2="${status.name}"` }],
            },
            format,
          },
        },
      },
    };
  });
}

// A rule buildStatusRules made, in this run or an earlier one (whose status
// column may have been another).
function isStatusRule(rule) {
  const condition = rule.booleanRule?.condition;
  return (
    condition?.type === "CUSTOM_FORMULA" &&
    /^=\$[A-Z]2="[^"]*"$/.test(condition.values?.[0]?.userEnteredValue ?? "")
  );
}

// A filter over the whole table; the owner's conditions stay.
function buildFilter(sheetId, width, current) {
  return {
    setBasicFilter: {
      filter: {
        ...current.basicFilter,
        range: {
          sheetId,
          startRowIndex: 0,
          startColumnIndex: 0,
          endColumnIndex: width,
        },
      },
    },
  };
}

function buildNumberFormat(range, numberFormat) {
  return {
    repeatCell: {
      range,
      cell: { userEnteredFormat: { numberFormat } },
      fields: "userEnteredFormat.numberFormat",
    },
  };
}

// Cells that warn before a hand edit but do not forbid it.
function buildWarning(range, description) {
  return {
    addProtectedRange: {
      protectedRange: { range, description, warningOnly: true },
    },
  };
}

// "#fff2cc" as the Sheets API takes a colour: channels from 0 to 1.
function rgb(hex) {
  const [red, green, blue] = [1, 3, 5].map(
    (start) => parseInt(hex.slice(start, start + 2), 16) / 255,
  );
  return { red, green, blue };
}
