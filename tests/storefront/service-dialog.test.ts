import assert from "node:assert/strict";
import { test } from "node:test";
import { createStorefrontStore } from "../../src/features/storefront/store";

test("a customer-care page opened from checkout closes back to checkout", () => {
  const store = createStorefrontStore();
  const state = () => store.getState();
  state().openDialog("checkoutPanel");
  state().openService("returns", "checkoutPanel");
  assert.equal(state().activeDialog, "serviceDialog");
  state().closeDialog();
  assert.equal(state().activeDialog, "checkoutPanel");
  state().closeDialog();
  assert.equal(state().activeDialog, null);
});

test("a page opened from another one still closes back to checkout", () => {
  const store = createStorefrontStore();
  store.getState().openService("returns", "checkoutPanel");
  store
    .getState()
    .openService("terms", store.getState().serviceReturn ?? undefined);
  store.getState().closeDialog();
  assert.equal(store.getState().activeDialog, "checkoutPanel");
});

test("a customer-care page opened from the page simply closes", () => {
  const store = createStorefrontStore();
  store.getState().openService("returns");
  store.getState().closeDialog();
  assert.equal(store.getState().activeDialog, null);
});

test("moving on to another dialog forgets where the page came from", () => {
  const store = createStorefrontStore();
  store.getState().openService("returns", "checkoutPanel");
  store.getState().openDialog("cartPanel");
  assert.equal(store.getState().serviceReturn, null);
  store.getState().closeDialog();
  assert.equal(store.getState().activeDialog, null);
});

test("closing everything does not step back to checkout", () => {
  const store = createStorefrontStore();
  store.getState().openService("returns", "checkoutPanel");
  store.getState().closeAllDialogs();
  assert.equal(store.getState().activeDialog, null);
  assert.equal(store.getState().serviceReturn, null);
});
