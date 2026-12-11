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

function buildRestockDetails(payload) {
  return [
    payload.productLabel,
    payload.email,
    payload.languageLabel,
    "Ожидает",
  ].map(textCell);
}

// A literal text cell: "=1+1" stays text instead of becoming a formula.
function textCell(value) {
  return { userEnteredValue: { stringValue: value } };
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

// Overwrites cell values in one row starting at columnIndex, keeping formats.
function buildCellsUpdate(sheetId, rowIndex, columnIndex, cells) {
  return {
    updateCells: {
      start: { sheetId, rowIndex, columnIndex },
      rows: [{ values: cells }],
      fields: "userEnteredValue",
    },
  };
}

function getBookSheet(name, notFoundCode) {
  const spreadsheetId =
    PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID");

  if (!spreadsheetId) {
    throw new Error("spreadsheet_id_missing");
  }

  const spreadsheet = SpreadsheetApp.openById(spreadsheetId);

  const sheet = spreadsheet.getSheetByName(name);

  if (!sheet) {
    throw new Error(notFoundCode);
  }

  return sheet;
}

function getRestockSheet() {
  return getBookSheet("Заявки на поступление", "restock_sheet_not_found");
}

function buildRestockDateUpdate(sheetId, rowIndex, requestedAt, timeZone) {
  return buildDateTimeUpdate(sheetId, rowIndex, 0, requestedAt, timeZone);
}

// Writes an ISO date as a local date-time cell in the book's time zone.
function buildDateTimeUpdate(
  sheetId,
  rowIndex,
  columnIndex,
  isoDate,
  timeZone,
) {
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
    updateCells: {
      start: { sheetId, rowIndex, columnIndex },
      rows: [
        {
          values: [
            {
              userEnteredValue: { numberValue },
              userEnteredFormat: {
                numberFormat: {
                  type: "DATE_TIME",
                  pattern: "dd.mm.yyyy hh:mm",
                },
              },
            },
          ],
        },
      ],
      fields: "userEnteredValue,userEnteredFormat.numberFormat",
    },
  };
}

function buildRestockUpdateCells(sheetId, rowIndex, payload) {
  return buildCellsUpdate(sheetId, rowIndex, 1, buildRestockDetails(payload));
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

function hasOpenRestockRequest(sheet, payload) {
  const matches = sheet
    .createDeveloperMetadataFinder()
    .withKey("restock_variant_key")
    .withValue(payload.variantKey)
    .withLocationType(SpreadsheetApp.DeveloperMetadataLocationType.ROW)
    .find();

  return matches.some((match) => {
    const row = match.getLocation().getRow();
    const [email, , status] = sheet
      .getRange(row.getRow(), 3, 1, 3)
      .getValues()[0];

    return email === payload.email && status === "Ожидает";
  });
}

function saveRestockRequest(payload) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) {
    return { ok: false, code: "storage_busy" };
  }

  try {
    const sheet = getRestockSheet();
    if (hasOpenRestockRequest(sheet, payload)) {
      return { ok: true, status: "duplicate" };
    }

    const spreadsheet = sheet.getParent();
    const sheetId = sheet.getSheetId();
    const rowIndex = sheet.getLastRow();

    const requests = [
      ...buildRowGrowth(sheet, rowIndex),
      buildRestockDateUpdate(
        sheetId,
        rowIndex,
        payload.requestedAt,
        spreadsheet.getSpreadsheetTimeZone(),
      ),
      buildRestockUpdateCells(sheetId, rowIndex, payload),
      buildRestockMetadata(sheetId, rowIndex, payload.variantKey),
    ];

    Sheets.Spreadsheets.batchUpdate({ requests }, spreadsheet.getId());

    return { ok: true, status: "created" };
  } finally {
    lock.releaseLock();
  }
}

// Run once from the Apps Script editor to convert dates written by older versions.
function normalizeRestockDates() {
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);

  try {
    const sheet = getRestockSheet();
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return 0;

    const spreadsheet = sheet.getParent();
    const sheetId = sheet.getSheetId();
    const timeZone = spreadsheet.getSpreadsheetTimeZone();
    const range = sheet.getRange(2, 1, lastRow - 1, 1);
    const formulas = range.getFormulas();
    const requests = [];
    const legacyDatePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

    range.getValues().forEach(([value], index) => {
      if (
        formulas[index][0] ||
        typeof value !== "string" ||
        !legacyDatePattern.test(value) ||
        !Number.isFinite(Date.parse(value))
      ) {
        return;
      }

      requests.push(
        buildRestockDateUpdate(sheetId, index + 1, value, timeZone),
      );
    });

    if (requests.length > 0) {
      Sheets.Spreadsheets.batchUpdate({ requests }, spreadsheet.getId());
    }
    return requests.length;
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------------------
// Orders sheet «Заказы»
// ---------------------------------------------------------------------------
// Columns A–I are written by the site: № заказа, Дата оплаты, Что изготовить,
// Покупатель, Телефон, Эл. почта, Язык, Пункт InPost, Оплата.
// Column J «Статус заказа» is set to «Новый» once, on creation.
// Columns J «Статус заказа» and K «Трек-номер» belong to the owner after that and
// are never overwritten. Columns L «Сумма» and M «Возвращено» are the site's
// again: the order's total and the refunded part, as numbers in złoty the
// owner can add up. A payload without them (from a site older than this
// script) leaves them as they are, so the site and this script can be
// updated in either order. The server sends the current order state every
// time, so a repeated call is safe.

// A refund of zero shows as an empty cell but still counts in a sum.
const MONEY_FORMAT = '#,##0.00" zł";-#,##0.00" zł";""';

function getOrdersSheet() {
  return getBookSheet("Заказы", "orders_sheet_not_found");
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

// Text cells C–I in sheet order. Written as stringValue so a value such as
// "=1+1" or a phone number with a leading zero stays literal text.
function buildOrderDetails(payload) {
  return [
    payload.itemsLabel,
    payload.customerName,
    payload.phone,
    payload.email,
    payload.languageLabel,
    payload.pickupPointLabel,
    payload.paymentLabel,
  ].map(textCell);
}

// The sums may be left out (see above); when sent, both are whole grosze.
function hasValidAmounts(payload) {
  const amounts = [payload.amountTotal, payload.amountRefunded];
  if (amounts.every((amount) => amount === undefined)) return true;
  return amounts.every((amount) => Number.isSafeInteger(amount) && amount >= 0);
}

function moneyCell(grosze) {
  return {
    userEnteredValue: { numberValue: grosze / 100 },
    userEnteredFormat: {
      numberFormat: { type: "NUMBER", pattern: MONEY_FORMAT },
    },
  };
}

// «Сумма» and «Возвращено» (L, M), with their money format, so the cells
// read right even before setupOrderBook has run.
function buildOrderAmountsUpdate(sheetId, rowIndex, payload) {
  return {
    updateCells: {
      start: { sheetId, rowIndex, columnIndex: 11 },
      rows: [
        {
          values: [
            moneyCell(payload.amountTotal),
            moneyCell(payload.amountRefunded),
          ],
        },
      ],
      fields: "userEnteredValue,userEnteredFormat.numberFormat",
    },
  };
}

// 1-based row number of the order, or null if the sheet has no such order.
// Compares whole values in column A, so ord_1 never finds ord_10.
// TextFinder.findNext() is not used: it starts after the first cell of the
// range and missed an order in A2.
function findOrderRow(sheet, orderId) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return null;

  const orderIds = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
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
    const spreadsheet = sheet.getParent();
    const sheetId = sheet.getSheetId();
    const existingRow = findOrderRow(sheet, payload.orderId);
    const isNew = existingRow === null;
    // batchUpdate counts rows from 0; getLastRow is 1-based, so for a new
    // order it already points at the first empty row.
    const rowIndex = isNew ? sheet.getLastRow() : existingRow - 1;

    const requests = [
      ...(isNew ? buildRowGrowth(sheet, rowIndex) : []),
      buildCellsUpdate(sheetId, rowIndex, 0, [textCell(payload.orderId)]),
      buildDateTimeUpdate(
        sheetId,
        rowIndex,
        1,
        payload.paidAt,
        spreadsheet.getSpreadsheetTimeZone(),
      ),
      buildCellsUpdate(sheetId, rowIndex, 2, buildOrderDetails(payload)),
    ];

    if (payload.amountTotal !== undefined) {
      requests.push(buildOrderAmountsUpdate(sheetId, rowIndex, payload));
    }

    // The owner owns «Статус заказа» after creation and «Трек-номер» always.
    if (isNew) {
      requests.push(
        buildCellsUpdate(sheetId, rowIndex, 9, [textCell("Новый")]),
      );
    }

    Sheets.Spreadsheets.batchUpdate({ requests }, spreadsheet.getId());

    return { ok: true, status: isNew ? "created" : "updated" };
  } finally {
    lock.releaseLock();
  }
}
