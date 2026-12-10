import assert from "node:assert/strict";
import { test } from "node:test";
import { pickLanguage } from "../../src/features/storefront/lib/language";

test("prefers the language the shopper chose before", () => {
  assert.equal(pickLanguage("ru", "pl-PL,pl;q=0.9"), "ru");
});

test("falls back to the best supported browser language", () => {
  assert.equal(
    pickLanguage(undefined, "de-DE,de;q=0.9,pl;q=0.8,en;q=0.5"),
    "pl",
  );
  assert.equal(pickLanguage(undefined, "uk-UA"), "uk");
});

test("ignores unsupported or empty values", () => {
  assert.equal(pickLanguage(undefined, "pl;q=0,en;q=0.4"), "en");
});

test("with no language of the store, falls back to Polish (x-default)", () => {
  assert.equal(pickLanguage("xx", "de-DE,fr;q=0.8"), "pl");
  assert.equal(pickLanguage(undefined, null), "pl");
});
