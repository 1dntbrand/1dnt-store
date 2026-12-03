import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import messages from "../../src/features/storefront/data/messages.json";
import services from "../../src/features/storefront/data/services.json";
import type {
  ServiceSection,
  ServiceText,
} from "../../src/features/storefront/lib/service-text";

const copy = services as Record<string, ServiceText>;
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
  returnsPolicy: text.returnsPolicy.sections.map(sectionShape),
});
const blocks = (text: ServiceText) =>
  [...text.pages.flat(), ...text.returnsPolicy.sections].flatMap(
    (section) => section.blocks,
  );
const downloads = (text: ServiceText) =>
  blocks(text).flatMap((block) =>
    typeof block === "object" && "download" in block
      ? [block.download.href]
      : [],
  );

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
    assert.match(href, /^\/forms\/[\w-]+\.pdf$/);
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
    const policyTimes = text.returnsPolicy.sections.find((section) =>
      section.title.startsWith("5. "),
    );
    assert.ok(policyTimes, language);
    assert.deepEqual(ranges(words([text.pages[1][0]])), expected, language);
    assert.deepEqual(ranges(words([policyTimes])), expected, language);
    assert.deepEqual(ranges(faq[language]), expected, language);
  }
});
