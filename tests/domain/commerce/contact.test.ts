import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import {
  contactEmailMaxLength,
  isContactEmail,
  isContactName,
} from "../../../src/domain/commerce/contact";

test("a name needs two to 99 characters after trimming", () => {
  assert.equal(isContactName("Li"), true);
  assert.equal(isContactName("  Anna  "), true);
  assert.equal(isContactName("A"), false);
  assert.equal(isContactName("  A  "), false);
  assert.equal(isContactName(""), false);
  assert.equal(isContactName("a".repeat(99)), true);
  assert.equal(isContactName("a".repeat(100)), false);
});

test("an email is checked like the server's zod check, after trimming", () => {
  const cases = [
    "ann@example.com",
    " ann@example.com ",
    "ann.nowak+shop@mail.example.pl",
    "a@b.c",
    "a..b@example.pl",
    ".ann@example.pl",
    "ann@example",
    "no-at-sign",
    "ann@exa mple.pl",
    "zoë@example.pl",
  ];
  for (const value of cases) {
    assert.equal(
      isContactEmail(value),
      z.email().safeParse(value.trim()).success,
      value,
    );
  }
});

test("an email may use the full length SMTP allows", () => {
  const domain = "@example.pl";
  const longest = "a".repeat(contactEmailMaxLength - domain.length) + domain;
  assert.equal(isContactEmail(longest), true);
  assert.equal(isContactEmail(`a${longest}`), false);
});
