import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getCountries,
  getCountryCallingCode,
  type CountryCode,
} from "libphonenumber-js/max";
import {
  editPhone,
  isCodeOnly,
  pickPhoneCountry,
  settlePhone,
  sharedCodes,
  typePhone,
  type PhoneField,
} from "../../src/features/storefront/lib/phone-input";
import {
  findCountries,
  phoneCountries,
} from "../../src/features/storefront/lib/phone-countries";

const empty: PhoneField = { value: "", country: "PL" };

/** Types one key after another at the end, as a shopper does. */
const keys = (text: string, from: PhoneField = empty) =>
  [...text].reduce<PhoneField>((field, key) => {
    const { value, country } = typePhone(
      field.value + key,
      field.value.length + 1,
      field,
    );
    return { value, country };
  }, from);

/** Deletes one key at `at` with Backspace or Delete. */
const erase = (
  field: PhoneField,
  at = field.value.length,
  deleting: "back" | "forward" = "back",
) => {
  const from = deleting === "back" ? at - 1 : at;
  const text = field.value.slice(0, from) + field.value.slice(from + 1);
  return typePhone(text, from, field, deleting);
};

test("a number typed without a code gets the country's", () => {
  assert.equal(keys("5").value, "+48 5");
  assert.deepEqual(keys("512345678"), {
    value: "+48 512 345 678",
    country: "PL",
  });
});

test("a typed code brings its country and its spacing", () => {
  for (const [typed, value, country] of [
    ["+380671234567", "+380 67 123 4567", "UA"],
    ["00380671234567", "+380 67 123 4567", "UA"],
    ["+375291234567", "+375 29 123 45 67", "BY"],
    ["+4915112345678", "+49 1511 2345678", "DE"],
    ["+14165551234", "+1 416 555 1234", "CA"],
    ["+12125551234", "+1 212 555 1234", "US"],
    ["+77011234567", "+7 701 123 4567", "KZ"],
  ] as const)
    assert.deepEqual(keys(typed), { value, country });
});

test("every shared code has a main country", () => {
  const places = new Map<string, CountryCode[]>();
  for (const country of getCountries()) {
    const code = getCountryCallingCode(country);
    places.set(code, [...(places.get(code) ?? []), country]);
  }
  for (const [code, countries] of places) {
    if (countries.length === 1) assert.equal(sharedCodes[code], undefined);
    else assert.ok(countries.includes(sharedCodes[code]), code);
  }
  assert.equal(keys("+1").country, "US");
  // A country picked by hand stays while the number fits it.
  assert.equal(keys("2", { value: "+1 ", country: "CA" }).country, "CA");
});

test("a code put in after the one already there replaces it", () => {
  const field: PhoneField = { value: "+48 ", country: "PL" };
  assert.equal(keys("+380", field).country, "UA");
  assert.equal(editPhone("+48 +380671234567", field).value, "+380 67 123 4567");
  // After a number, a stray plus is only a stray plus.
  assert.equal(
    editPhone("+48 512 345+", { value: "+48 512 345", country: "PL" }).value,
    "+48 512 345",
  );
});

test("a whole number filled in by the browser is understood", () => {
  for (const text of [
    "512345678",
    "+48512345678",
    "48512345678",
    "0048 512-345-678",
  ])
    assert.equal(editPhone(text, empty).value, "+48 512 345 678", text);
  assert.deepEqual(editPhone("+49 (0)1512 3456789", empty).country, "DE");
});

test("the field can be emptied, and a lone code empties itself", () => {
  let field = keys("512");
  for (let i = 0; i < 12 && field.value; i++) field = erase(field);
  assert.equal(field.value, "");
  assert.equal(field.country, "PL");
  assert.equal(settlePhone({ value: "+48 ", country: "PL" }).value, "");
  assert.ok(isCodeOnly("+48 "));
  assert.ok(!isCodeOnly("+48 5"));
});

test("Backspace and Delete at a space take the digit beyond it", () => {
  const field: PhoneField = { value: "+48 512 345 678", country: "PL" };
  const back = erase(field, 8);
  assert.equal(back.value, "+48 513 456 78");
  assert.equal(back.value.slice(0, back.cursor).replace(/\s/g, ""), "+4851");
  const forward = erase(field, 7, "forward");
  assert.equal(forward.value, "+48 512 456 78");
  assert.equal(
    forward.value.slice(0, forward.cursor).replace(/\s/g, ""),
    "+48512",
  );
});

test("the cursor stays with its digit while the spaces move", () => {
  const field: PhoneField = { value: "+48 512 345 67", country: "PL" };
  // A 0 typed between the 5 and the 1.
  const next = typePhone("+48 5012 345 67", 6, field);
  assert.equal(next.value, "+48 501 234 567");
  assert.equal(next.value.slice(next.cursor), "1 234 567");
});

test("the same number filled in again without spaces stays whole", () => {
  const field: PhoneField = { value: "+48 512 345 678", country: "PL" };
  assert.equal(typePhone("+48512345678", 12, field).value, "+48 512 345 678");
});

test("the plus does not go without its code", () => {
  const field: PhoneField = { value: "+48 512 345 678", country: "PL" };
  assert.equal(erase(field, 1).value, field.value);
});

test("a picked country brings its code and keeps the number", () => {
  assert.equal(pickPhoneCountry("UA", empty).value, "+380 ");
  assert.equal(
    pickPhoneCountry("UA", { value: "+48 671234567", country: "PL" }).value,
    "+380 67 123 4567",
  );
  assert.equal(
    pickPhoneCountry("DE", { value: "+9", country: "PL" }).value,
    "+49 ",
  );
});

test("leaving the field tidies a whole number", () => {
  assert.equal(
    settlePhone({ value: "+380 067 123 4567", country: "UA" }).value,
    "+380 67 123 4567",
  );
  // A number kept by an older visit, without its code.
  assert.equal(
    settlePhone({ value: "512 345 678", country: "PL" }).value,
    "+48 512 345 678",
  );
});

test("the list starts with the common countries and finds the rest", () => {
  const all = phoneCountries("ru");
  assert.equal(all.length, getCountries().length);
  assert.deepEqual(
    all.slice(0, 4).map(({ code }) => code),
    ["PL", "UA", "BY", "DE"],
  );
  const first = (search: string) => findCountries(all, search)[0]?.code;
  assert.equal(first("укр"), "UA");
  assert.equal(first("Ukraina"), "UA");
  assert.equal(first("niemcy"), "DE");
  assert.equal(first("lotwa"), "LV");
  assert.equal(first("+48"), "PL");
  assert.equal(first("00 380"), "UA");
  assert.equal(first("1"), "US");
  assert.equal(findCountries(all, "яяя").length, 0);
  assert.equal(findCountries(all, " "), all);
});
