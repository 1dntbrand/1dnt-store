import assert from "node:assert/strict";
import { test } from "node:test";
import {
  companyNameMaxLength,
  compactNip,
  isCompanyText,
  isNipChecksum,
  parseNip,
  parsePostalCity,
} from "../../../src/domain/commerce/company";

test("a NIP is ten digits whose last one is the check digit", () => {
  assert.equal(isNipChecksum("1234563218"), true);
  assert.equal(isNipChecksum("5213641211"), true);
  // One digit changed, two swapped.
  assert.equal(isNipChecksum("1234563219"), false);
  assert.equal(isNipChecksum("2134563218"), false);
  assert.equal(isNipChecksum("123456321"), false);
  assert.equal(isNipChecksum("12345632180"), false);
  assert.equal(isNipChecksum("12345632a8"), false);
});

test("a sum giving 10 is no NIP", () => {
  // 123456789: 6+10+21+8+15+24+35+48+63 = 230, and 230 mod 11 = 10, so no
  // tenth digit makes it a NIP.
  for (let last = 0; last <= 9; last++) {
    assert.equal(isNipChecksum(`123456789${last}`), false);
  }
});

test("ten equal digits are refused although their check digit matches", () => {
  for (let digit = 0; digit <= 9; digit++) {
    assert.equal(isNipChecksum(String(digit).repeat(10)), false);
  }
});

test("a NIP may be typed with PL, spaces and dashes", () => {
  for (const typed of [
    "1234563218",
    "123-456-32-18",
    "123 456 32 18",
    "PL1234563218",
    "pl 123-456-32-18",
    " PL 123 45 63 218 ",
  ]) {
    assert.equal(compactNip(typed), "1234563218", typed);
    assert.equal(parseNip(typed), "1234563218", typed);
  }
});

test("a wrong or foreign tax number is not a NIP", () => {
  for (const typed of [
    "",
    "1234563219",
    "DE123456789",
    "PL123456321",
    "123.456.32.18",
    `${" ".repeat(20)}1234563218`,
  ]) {
    assert.equal(parseNip(typed), null, typed);
  }
});

test("a company line needs two characters after trimming and fits its limit", () => {
  assert.equal(isCompanyText(" AB ", companyNameMaxLength), true);
  assert.equal(isCompanyText(" A ", companyNameMaxLength), false);
  assert.equal(isCompanyText("", companyNameMaxLength), false);
  assert.equal(isCompanyText("a".repeat(200), companyNameMaxLength), true);
  assert.equal(isCompanyText("a".repeat(201), companyNameMaxLength), false);
});

test("postcode and town are tidied into one line", () => {
  const cases: [string, string][] = [
    ["05-500 Piaseczno", "05-500 Piaseczno"],
    ["05500 Piaseczno", "05-500 Piaseczno"],
    [" 05-500,  Piaseczno ", "05-500 Piaseczno"],
    ["00-503   Warszawa  Śródmieście", "00-503 Warszawa Śródmieście"],
    ["43-300 Bielsko-Biała", "43-300 Bielsko-Biała"],
  ];
  for (const [typed, expected] of cases) {
    assert.equal(parsePostalCity(typed), expected, typed);
  }
});

test("a line without a Polish postcode or a town is refused", () => {
  for (const typed of [
    "",
    "Piaseczno",
    "Piaseczno 05-500",
    "05-500",
    "05-500 12",
    "5-500 Piaseczno",
    "05-5000 Piaseczno",
    `05-500 ${"a".repeat(100)}`,
  ]) {
    assert.equal(parsePostalCity(typed), null, typed);
  }
});
