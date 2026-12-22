import assert from "node:assert/strict";
import { test } from "node:test";
import services from "../../src/features/storefront/data/services.json";
import { config as proxyConfig } from "../../src/proxy";
import {
  leadsNowhere,
  statisticsFolders,
  staysOpenWhenClosed,
  whenClosed,
} from "../../src/server/store-switch";

test("finishing a paid order keeps working while the store is closed", () => {
  for (const path of [
    "/api/stripe/webhook",
    "/checkout/result",
    "/api/checkout/result",
    "/api/tasks/notifications",
    "/api/telegram/webhook",
    "/api/orders/sheet",
  ]) {
    assert.equal(staysOpenWhenClosed(path), true, path);
  }
});

test("new orders, forms and the shop itself close", () => {
  for (const path of [
    "/",
    "/api/checkout",
    "/api/restock",
    "/checkout",
    "/checkout/result/x",
    "/api/checkout/result-x",
    "/api/stripe/webhook/extra",
    "/api/tasks",
    "/api/stripe",
    "/api/telegram",
  ]) {
    assert.equal(staysOpenWhenClosed(path), false, path);
  }
});

test("a closed store shows the placeholder only at public pages", () => {
  for (const path of ["/pl", "/en", "/ru", "/uk"])
    assert.equal(whenClosed(path), "placeholder", path);
  assert.equal(whenClosed("/api/checkout"), "closed-api");
  assert.equal(whenClosed("/api"), "closed-api");
  assert.equal(whenClosed("/checkout/result"), "open");
  assert.equal(whenClosed("/api/stripe/webhook"), "open");
  for (const path of [
    "/pl/coming-soon",
    "/pl/made-up",
    "/checkout",
    "/checkout/result/x",
  ])
    assert.equal(whenClosed(path), "not-found", path);
});

test("an unknown first segment leads nowhere; languages and app folders do", () => {
  for (const path of ["/de", "/wp-admin", "/coming-soon", "/de/coming-soon"])
    assert.equal(leadsNowhere(path), true, path);
  for (const path of [
    "/",
    "/pl",
    "/en/coming-soon",
    "/pl/made-up",
    "/api/checkout",
    "/checkout/result",
  ])
    assert.equal(leadsNowhere(path), false, path);
});

test("the visit statistics pass, from the folder Vercel names at the build", () => {
  const config = (path: string) =>
    JSON.stringify({
      analytics: {
        scriptSrc: `${path}/script.js`,
        viewEndpoint: `${path}/view`,
      },
    });
  assert.deepEqual(statisticsFolders(config("/a1b2c3")), [
    "/_vercel/insights/",
    "/a1b2c3/",
  ]);
  // Never a folder of the store itself, whatever the variable says.
  for (const value of [undefined, "", "{", "{}", config("/api"), config("/pl")])
    assert.deepEqual(statisticsFolders(value), ["/_vercel/insights/"]);
});

test("the PDFs shoppers download never reach the proxy, pages do", () => {
  const matcher = new RegExp(`^${proxyConfig.matcher[0]}$`);
  const files = JSON.stringify(services).match(/\/[\w/-]+\.pdf/g) ?? [];
  assert.ok(files.length > 0);
  for (const file of new Set(files)) assert.doesNotMatch(file, matcher, file);
  for (const page of ["/pl", "/de", "/checkout/result", "/api/checkout"])
    assert.match(page, matcher, page);
});
