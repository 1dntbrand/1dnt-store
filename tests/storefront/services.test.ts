import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import messages from "../../src/features/storefront/data/messages.json";
import services from "../../src/features/storefront/data/services.json";
import { TERMS_VERSION } from "../../src/domain/commerce/terms";
import en from "../../src/features/storefront/data/documents/en.json";
import pl from "../../src/features/storefront/data/documents/pl.json";
import ru from "../../src/features/storefront/data/documents/ru.json";
import uk from "../../src/features/storefront/data/documents/uk.json";
import {
  documentIds,
  serviceIds,
  type ServiceSection,
  type ServiceText,
} from "../../src/features/storefront/lib/service-text";

const copy = services as unknown as Record<string, ServiceText>;
const documents: Record<string, object> = { en, pl, ru, uk };
const kind = (block: ServiceSection["blocks"][number]) =>
  typeof block === "string" ? "text" : Object.keys(block)[0];
const sectionShape = (section: ServiceSection) => ({
  blocks: section.blocks.map(kind),
  rows: section.blocks.flatMap((block) =>
    typeof block === "object" && "rows" in block
      ? block.rows.map(([, value]) => value === null)
      : [],
  ),
});
const shape = (text: ServiceText) => ({
  pages: text.pages.map((page) => page.map(sectionShape)),
});
const blocks = (text: ServiceText) =>
  text.pages.flat().flatMap((section) => section.blocks);
const downloads = (text: ServiceText) => [
  ...blocks(text).flatMap((block) =>
    typeof block === "object" && "download" in block
      ? [block.download.href]
      : [],
  ),
  ...documentIds.map((id) => text.documents[id].download.href),
];

test("every language has the same customer-care structure as English", () => {
  for (const [language, text] of Object.entries(copy)) {
    assert.equal(text.labels.length, text.pages.length, language);
    assert.deepEqual(shape(text), shape(copy.en), language);
  }
});

test("details that are known appear the same in every language", () => {
  const values = (text: ServiceText) =>
    text.pages
      .flat()
      .flatMap((section) =>
        section.blocks.flatMap((block) =>
          typeof block === "object" && "address" in block
            ? [block.address]
            : [],
        ),
      );
  for (const text of Object.values(copy)) {
    assert.deepEqual(values(text), values(copy.en));
    assert.deepEqual(downloads(text), downloads(copy.en));
  }
});

test("every downloadable form is a file the site serves", () => {
  assert.ok(downloads(copy.en).length > 0);
  for (const href of new Set(Object.values(copy).flatMap(downloads))) {
    assert.match(href, /^\/(forms|documents)\/[\w-]+\.pdf$/);
    assert.ok(existsSync(`public${href}`), href);
  }
});

test("production and delivery times read the same everywhere they appear", () => {
  // Ranges such as 1–3 or 3–7 working days, written out in every language.
  const ranges = (text: string) =>
    [...new Set(text.match(/\d+–\d+/g) ?? [])].sort();
  const words = (sections: ServiceSection[]) =>
    JSON.stringify(sections.map((section) => section.blocks));
  const faq = messages.faqDeliveryTimeA as Record<string, string>;
  const expected = ranges(words([copy.en.pages[1][0]]));
  assert.equal(expected.length, 3);
  for (const [language, text] of Object.entries(copy)) {
    assert.deepEqual(ranges(words([text.pages[1][0]])), expected, language);
    // The terms page repeats two of them, without the total.
    const terms = ranges(words(text.pages[serviceIds.indexOf("terms")]));
    assert.deepEqual(terms, ["1–3", "3–7"], language);
    assert.deepEqual(ranges(faq[language]), expected, language);
  }
});

test("the legal documents have the same structure and numbers in every language", () => {
  // Everything but the words: nesting, list styles and, in each text, the
  // section signs, addresses and article, register and phone numbers.
  const facts = (text: string) =>
    [
      ...new Set(text.match(/§ \d+|https?:[^\s,;)]+|[\w.]+@[\w.]+\w|\d{2,}/g)),
    ].sort();
  const skeleton = (value: unknown, key = ""): unknown => {
    if (typeof value === "string")
      return key === "style" ? value : facts(value);
    if (Array.isArray(value)) return value.map((item) => skeleton(item));
    return Object.fromEntries(
      Object.entries(value as object).map(([name, item]) => [
        name,
        skeleton(item, name),
      ]),
    );
  };
  assert.deepEqual(Object.keys(documents).sort(), Object.keys(copy).sort());
  for (const [language, text] of Object.entries(documents)) {
    assert.deepEqual(Object.keys(text), [...documentIds], language);
    assert.deepEqual(skeleton(text), skeleton(pl), language);
  }
});

test("the terms accepted at checkout are the ones in force on the page", () => {
  const [year, , day] = TERMS_VERSION.split("-");
  const inForce = (pl.terms as ServiceSection[])
    .flatMap((section) => section.blocks)
    .filter((block) => JSON.stringify(block).includes("obowiązuje od dnia"));
  assert.equal(inForce.length, 1);
  assert.match(
    JSON.stringify(inForce),
    new RegExp(`obowiązuje od dnia: ${Number(day)} \\p{L}+ ${year} r`, "u"),
  );
});
