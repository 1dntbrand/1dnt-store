import assert from "node:assert/strict";
import { test } from "node:test";
import {
  sheetLinkTarget,
  sheetLinkUrl,
  sheetUrlAt,
  signSheetLink,
  verifySheetLink,
} from "../../../src/server/orders/sheet-link";

const secret = "sheet-link-test-secret";
const sheet = "https://docs.google.com/spreadsheets/d/book/edit";

test("the button link carries the order and its signature", () => {
  const url = new URL(sheetLinkUrl("ord_1", "https://dev.1dnt.eu", secret));
  assert.equal(
    url.origin + url.pathname,
    "https://dev.1dnt.eu/api/orders/sheet",
  );
  assert.equal(url.searchParams.get("order"), "ord_1");
  assert.equal(url.searchParams.get("sig"), signSheetLink("ord_1", secret));
});

test("a signature fits its order and secret only", () => {
  const sig = signSheetLink("ord_1", secret);
  assert.equal(verifySheetLink("ord_1", sig, secret), true);
  assert.equal(verifySheetLink("ord_2", sig, secret), false);
  assert.equal(verifySheetLink("ord_1", sig, "another-secret"), false);
  assert.equal(verifySheetLink("ord_1", sig.slice(1), secret), false);
});

test("the sheet opens on the order's row, columns A to K selected", () => {
  assert.equal(
    sheetUrlAt(sheet, { row: 12, sheetId: 0 }),
    `${sheet}#gid=0&range=A12:K12`,
  );
  // A link copied with its own anchor gets ours instead.
  assert.equal(
    sheetUrlAt(`${sheet}?gid=5#gid=5`, { row: 3, sheetId: 5 }),
    `${sheet}?gid=5#gid=5&range=A3:K3`,
  );
});

const deps = (place: { row: number; sheetId: number } | null | "fails") => ({
  secret,
  sheetUrl: () => sheet,
  locate: async () => {
    if (place === "fails") throw new Error("book down");
    return place;
  },
});

test("a tapped button goes to the order's current row", async () => {
  const target = await sheetLinkTarget(
    { order: "ord_1", sig: signSheetLink("ord_1", secret) },
    deps({ row: 7, sheetId: 0 }),
  );
  assert.equal(target, `${sheet}#gid=0&range=A7:K7`);
});

test("without the row the sheet still opens", async () => {
  const query = { order: "ord_1", sig: signSheetLink("ord_1", secret) };
  assert.equal(await sheetLinkTarget(query, deps(null)), sheet);
  assert.equal(await sheetLinkTarget(query, deps("fails")), sheet);
});

test("a link that is not ours goes nowhere", async () => {
  const sig = signSheetLink("ord_1", secret);
  for (const query of [
    { order: "ord_2", sig },
    { order: "ord_1", sig: "forged" },
    { order: "ord_1", sig: null },
    { order: null, sig },
    { order: "../etc", sig },
  ]) {
    assert.equal(
      await sheetLinkTarget(query, deps({ row: 2, sheetId: 0 })),
      null,
    );
  }
});
