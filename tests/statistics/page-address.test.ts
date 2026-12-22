import assert from "node:assert/strict";
import { test } from "node:test";
import { pageAddress } from "../../src/features/statistics/page-address";

test("the statistics never see the order number or the signed token", () => {
  assert.equal(
    pageAddress(
      "https://1dnt.eu/checkout/result?order=1DNT-1&expires=1&token=x#top",
    ),
    "https://1dnt.eu/checkout/result",
  );
  assert.equal(pageAddress("https://1dnt.eu/pl#collars"), "https://1dnt.eu/pl");
  assert.equal(pageAddress("https://1dnt.eu/pl"), "https://1dnt.eu/pl");
});
