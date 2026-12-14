import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyCompanyValues } from "../../src/features/storefront/lib/checkout-company";
import {
  FORM_DRAFT_KEY,
  clearFormDraft,
  readFormDraft,
  saveFormDraft,
  type CheckoutFormDraft,
} from "../../src/features/storefront/lib/checkout-form-draft";

const memoryStorage = (broken = false): Storage => {
  const data = new Map<string, string>();
  const guard = () => {
    if (broken) throw new Error("SecurityError");
  };
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    key: (index) => [...data.keys()][index] ?? null,
    getItem: (name) => {
      guard();
      return data.get(name) ?? null;
    },
    setItem: (name, value) => {
      guard();
      data.set(name, String(value));
    },
    removeItem: (name) => {
      guard();
      data.delete(name);
    },
  };
};

const draft: CheckoutFormDraft = {
  values: {
    firstName: "Anna",
    lastName: "Nowak",
    email: "anna@example.com",
    phone: "512 345 678",
  },
  phoneCountry: "PL",
  pickupPoint: {
    id: "WAW01M",
    address: "Marszałkowska 1, 00-001 Warszawa",
    description: "Przy wejściu",
  },
  buyerType: "person",
  company: emptyCompanyValues,
};

const company = { nip: "123-456-32-18" };

test("a saved draft is read back, with or without a pickup point", () => {
  const storage = memoryStorage();
  saveFormDraft(storage, draft);
  assert.deepEqual(readFormDraft(storage), draft);

  saveFormDraft(storage, { ...draft, pickupPoint: null });
  assert.deepEqual(readFormDraft(storage), { ...draft, pickupPoint: null });
});

test("extra saved fields are dropped", () => {
  const storage = memoryStorage();
  storage.setItem(
    FORM_DRAFT_KEY,
    JSON.stringify({
      ...draft,
      accepted: true,
      values: { ...draft.values, note: "x" },
      pickupPoint: { ...draft.pickupPoint, extra: 1 },
    }),
  );
  assert.deepEqual(readFormDraft(storage), draft);
});

test("nothing saved, broken JSON or a wrong shape reads as no draft", () => {
  const storage = memoryStorage();
  assert.equal(readFormDraft(storage), null);
  for (const raw of [
    "{",
    "null",
    "[]",
    JSON.stringify({ ...draft, values: null }),
    JSON.stringify({ ...draft, values: { ...draft.values, email: 1 } }),
    JSON.stringify({ ...draft, phoneCountry: "pl" }),
    JSON.stringify({ ...draft, pickupPoint: { id: "" } }),
    JSON.stringify({
      ...draft,
      values: { ...draft.values, firstName: "a".repeat(301) },
    }),
  ]) {
    storage.setItem(FORM_DRAFT_KEY, raw);
    assert.equal(readFormDraft(storage), null, raw);
  }
});

test("clearing forgets the draft", () => {
  const storage = memoryStorage();
  saveFormDraft(storage, draft);
  clearFormDraft(storage);
  assert.equal(readFormDraft(storage), null);
});

test("a blocked storage never throws", () => {
  const storage = memoryStorage(true);
  assert.equal(readFormDraft(storage), null);
  assert.doesNotThrow(() => saveFormDraft(storage, draft));
  assert.doesNotThrow(() => clearFormDraft(storage));
});

test("the buyer type and the company come back, kept while buying privately too", () => {
  const storage = memoryStorage();
  saveFormDraft(storage, { ...draft, buyerType: "company", company });
  assert.deepEqual(readFormDraft(storage), {
    ...draft,
    buyerType: "company",
    company,
  });

  saveFormDraft(storage, { ...draft, buyerType: "person", company });
  assert.deepEqual(readFormDraft(storage), { ...draft, company });
});

test("a draft saved before companies existed reads as buying privately", () => {
  const storage = memoryStorage();
  const { values, phoneCountry, pickupPoint } = draft;
  storage.setItem(
    FORM_DRAFT_KEY,
    JSON.stringify({ values, phoneCountry, pickupPoint }),
  );
  assert.deepEqual(readFormDraft(storage), draft);
});

test("a company saved with its name and address keeps only its NIP", () => {
  const storage = memoryStorage();
  storage.setItem(
    FORM_DRAFT_KEY,
    JSON.stringify({
      ...draft,
      buyerType: "company",
      company: {
        ...company,
        companyName: "Psia Szkoła Anna Nowak",
        companyStreet: "ul. Leśna 12/4",
        companyPostalCity: "05-500 Piaseczno",
      },
    }),
  );
  assert.deepEqual(readFormDraft(storage), {
    ...draft,
    buyerType: "company",
    company,
  });
});

test("a broken company part is dropped, the contacts stay", () => {
  const storage = memoryStorage();
  for (const broken of [
    { buyerType: "company", company: null },
    { buyerType: "company", company: { nip: 5 } },
    { buyerType: "company", company: {} },
    { buyerType: "company", company: { nip: "x".repeat(301) } },
  ]) {
    storage.setItem(FORM_DRAFT_KEY, JSON.stringify({ ...draft, ...broken }));
    assert.deepEqual(readFormDraft(storage), {
      ...draft,
      buyerType: "company",
      company: emptyCompanyValues,
    });
  }
  storage.setItem(
    FORM_DRAFT_KEY,
    JSON.stringify({ ...draft, buyerType: "firm", company }),
  );
  assert.deepEqual(readFormDraft(storage), { ...draft, company });
});
