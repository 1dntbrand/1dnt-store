import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compactNip,
  isNipChecksum,
  parseNip,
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
